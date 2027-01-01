import { ApiForm, Field } from './Form';

export function ReportBook({ bookId, title }: { bookId: string; title: string }) {
  return (
    <details>
      <summary className="linkish">Report this book<span className="sr-only">: {title}</span></summary>
      <div className="mt-2 max-w-sm">
        <ApiForm action={`/api/books/${bookId}/report`} submit="Send report" resetOnSuccess>
          <Field label="What is wrong with it?" name="reason" required maxLength={500} />
        </ApiForm>
      </div>
    </details>
  );
}
