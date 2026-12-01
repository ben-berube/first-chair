import { NotFoundState } from "@/components/not-found-state";

export default function ResortNotFound() {
  return (
    <NotFoundState
      title="Resort not found"
      message="That resort isn't on the Ikon Pass list we track. Pick one from the full list or search for it."
    />
  );
}
