import Header from "@/components/Header";
import { StarterPicker } from "@/components/StarterPicker";

export default function NewNotebookPage() {
  return (
    <>
      <Header title="New notebook" back={{ href: "/", label: "notebooks" }} />
      <main className="p-4">
        <p className="mb-4 text-sm text-stone-600">Pick a notebook to start with.</p>
        <StarterPicker />
      </main>
    </>
  );
}
