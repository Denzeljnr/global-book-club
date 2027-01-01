import path from 'node:path';
import { DomUtils, parseDocument } from 'htmlparser2';
import { badRequest } from '../errors';
import { MAX_TEXT_BYTES } from './limits';
import { openZip, isSafeZipPath } from './zip';
import { sanitiseChapter, type Chapter } from './sanitise';

type Doc = ReturnType<typeof parseDocument>;
type Element = ReturnType<typeof DomUtils.findAll>[number];
type Node = Doc['children'][number];

const LICENCE_ID = 'pg-footer';
const LICENCE_TITLE = 'Project Gutenberg Licence';

const local = (name: string) => name.split(':').pop()!.toLowerCase();
const byName = (root: Doc | Element, name: string) => DomUtils.findAll((el) => local(el.name) === name, root.children);
const text = (node: Node) => DomUtils.textContent(node).replace(/\s+/g, ' ').trim();
const isElement = (node: Node): node is Element => 'attribs' in node && 'name' in node;

/** Resolves an href inside the archive; returns null for anything external or escaping. */
function resolve(base: string, href: string): { file: string; fragment: string } | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null;
  const [target = '', fragment = ''] = href.split('#');
  let decoded: string;
  try {
    decoded = decodeURIComponent(target);
  } catch {
    return null;
  }
  const file = decoded ? path.posix.join(path.posix.dirname(base), decoded) : base;
  return isSafeZipPath(file) ? { file, fragment } : null;
}

export async function parseEpub(bytes: Uint8Array): Promise<Chapter[]> {
  const zip = await openZip(bytes);
  if (!zip.has('mimetype') || (await zip.read('mimetype')).toString().trim() !== 'application/epub+zip') {
    throw badRequest('This is a zip file, not an EPUB.');
  }
  let textBytes = 0;
  const xml = async (name: string) => {
    const data = await zip.read(name);
    textBytes += data.length;
    if (textBytes > MAX_TEXT_BYTES) throw badRequest('This EPUB contains too much text to process.');
    return parseDocument(data.toString('utf8'), { xmlMode: true });
  };

  const container = await xml('META-INF/container.xml');
  const opfPath = byName(container, 'rootfile')[0]?.attribs['full-path'];
  if (!opfPath) throw badRequest('This EPUB has no table of contents.');
  const opf = await xml(opfPath);

  const manifest = new Map<string, { file: string; type: string; properties: string }>();
  for (const item of byName(opf, 'item')) {
    const target = resolve(opfPath, item.attribs.href ?? '');
    if (target && item.attribs.id) {
      manifest.set(item.attribs.id, {
        file: target.file,
        type: item.attribs['media-type'] ?? '',
        properties: item.attribs.properties ?? '',
      });
    }
  }
  const spine = byName(opf, 'itemref')
    .map((ref) => manifest.get(ref.attribs.idref ?? ''))
    .filter((item) => item !== undefined && /html|xml/.test(item.type))
    .map((item) => item!);

  // Chapter titles, keyed by file and then by anchor ('' means the start of the file).
  const toc = new Map<string, Map<string, string>>();
  const addToc = (base: string, href: string, label: string) => {
    const target = resolve(base, href);
    if (!target || !label) return;
    const anchors = toc.get(target.file) ?? new Map<string, string>();
    if (!anchors.has(target.fragment)) anchors.set(target.fragment, label.slice(0, 200));
    toc.set(target.file, anchors);
  };
  const nav = [...manifest.values()].find((item) => item.properties.includes('nav'));
  const ncx = [...manifest.values()].find((item) => item.type === 'application/x-dtbncx+xml');
  if (ncx && zip.has(ncx.file)) {
    for (const point of byName(await xml(ncx.file), 'navpoint')) {
      const content = point.children.filter(isElement).find((c) => local(c.name) === 'content');
      const label = point.children.filter(isElement).find((c) => local(c.name) === 'navlabel');
      if (content && label) addToc(ncx.file, content.attribs.src ?? '', text(label));
    }
  } else if (nav && zip.has(nav.file)) {
    for (const link of byName(await xml(nav.file), 'a')) addToc(nav.file, link.attribs.href ?? '', text(link));
  }

  const sections: { title: string; html: string }[] = [];
  for (const item of spine) {
    if (item === nav) continue;
    const doc = await xml(item.file);
    const body = byName(doc, 'body')[0];
    if (!body) continue;
    // Step through wrappers so that chapter anchors are among the siblings being split.
    let nodes: Node[] = body.children;
    for (;;) {
      const elements = nodes.filter(isElement);
      const only = elements.length === 1 ? elements[0]! : null;
      if (!only || !['div', 'section'].includes(local(only.name)) || only.attribs.id === LICENCE_ID) break;
      nodes = only.children;
    }

    const anchors = toc.get(item.file) ?? new Map<string, string>();
    let current = { title: anchors.get('') ?? '', parts: [] as string[] };
    const flush = () => {
      sections.push({ title: current.title, html: current.parts.join('') });
    };
    for (const node of nodes) {
      if (isElement(node)) {
        const ids = [node, ...DomUtils.findAll(() => true, node.children)].map((el) => el.attribs.id);
        const licence = node.attribs.id === LICENCE_ID;
        const anchor = ids.find((id) => id && anchors.has(id));
        const title = licence ? LICENCE_TITLE : anchor ? anchors.get(anchor)! : '';
        if (title) {
          flush();
          current = { title, parts: [] };
        }
      }
      current.parts.push(DomUtils.getOuterHTML(node, { xmlMode: false }));
    }
    flush();
  }

  const chapters: Chapter[] = [];
  // A part title page ("PROLOGUE" and nothing else) is joined to the chapter that follows it.
  type Opening = { title: string; html: string };
  let pendingHeading = null as Opening | null;
  for (const section of sections) {
    let html = sanitiseChapter(section.html);
    const plain = html.replace(/<[^>]+>/g, '').trim();
    if (!plain) continue;
    const heading = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/.exec(html)?.[1]?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const previous = chapters.at(-1);
    const body = html.replace(/<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/g, '').replace(/<[^>]+>/g, '').trim();
    const title = section.title || heading || '';
    if (!body) {
      pendingHeading = { title: pendingHeading?.title || title, html: `${pendingHeading?.html ?? ''}${html}\n` };
      continue;
    }
    const opening: Opening | null = pendingHeading;
    pendingHeading = null;
    if (opening) html = `${opening.html}${html}`;
    // A file with no title of its own continues the chapter before it.
    if (!title && !opening && previous && toc.size && previous.title !== LICENCE_TITLE) {
      previous.html += `\n${html}`;
      continue;
    }
    const full = opening?.title && title && opening.title !== title ? `${opening.title}: ${title}` : title || opening?.title;
    chapters.push({ title: decodeEntities(full || `Section ${chapters.length + 1}`), html });
  }
  // Headings left over at the very end still belong to the book.
  if (pendingHeading) chapters.push({ title: decodeEntities(pendingHeading.title || `Section ${chapters.length + 1}`), html: pendingHeading.html });
  if (!chapters.length) throw badRequest('No readable text was found in this EPUB.');
  return chapters;
}

function decodeEntities(value: string): string {
  return DomUtils.textContent(parseDocument(value)).slice(0, 200);
}

/** The picture an EPUB names as its cover, if it has one. */
export async function epubCover(bytes: Uint8Array): Promise<Buffer | null> {
  const zip = await openZip(bytes);
  const xml = async (name: string) => parseDocument((await zip.read(name)).toString('utf8'), { xmlMode: true });
  const opfPath = byName(await xml('META-INF/container.xml'), 'rootfile')[0]?.attribs['full-path'];
  if (!opfPath) return null;
  const opf = await xml(opfPath);
  const items = byName(opf, 'item');
  // EPUB 3 marks the item; EPUB 2 names it in the metadata.
  const named = byName(opf, 'meta').find((meta) => meta.attribs.name === 'cover')?.attribs.content;
  const item =
    items.find((i) => i.attribs.properties?.split(/\s+/).includes('cover-image')) ??
    items.find((i) => i.attribs.id === named && i.attribs['media-type']?.startsWith('image/'));
  const target = item && resolve(opfPath, item.attribs.href ?? '');
  return target && zip.has(target.file) ? zip.read(target.file) : null;
}
