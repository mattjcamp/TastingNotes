"use client";

export default function ConfirmDelete({
  ref,
  question,
  detail = "This can't be undone.",
  action = "Delete",
  onConfirm,
}: {
  ref: React.RefObject<HTMLDialogElement | null>;
  question: string;
  detail?: string;
  action?: string;
  onConfirm: () => void;
}) {
  return (
    <dialog
      ref={ref}
      aria-label={question}
      className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-2xl bg-white p-5"
    >
      <p className="font-medium">{question}</p>
      <p className="mt-1 text-sm text-stone-600">{detail}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium"
          onClick={() => ref.current?.close()}
        >
          Cancel
        </button>
        <button
          type="button"
          className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white"
          onClick={() => {
            ref.current?.close();
            onConfirm();
          }}
        >
          {action}
        </button>
      </div>
    </dialog>
  );
}
