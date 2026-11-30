import Link from "next/link";
import { StatePanel } from "@/components/states";

export default function NotFound() {
  return (
    <StatePanel page title="That page isn’t in our catalogue" action={<Link href="/" className="btn btn-primary">Go home</Link>}>
      The film or page you were looking for does not exist.
    </StatePanel>
  );
}
