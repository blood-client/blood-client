import type { Metadata } from "next";
import { Hackathon } from "@/components/hackathon/Hackathon";

export const metadata: Metadata = { title: "Hackathon, Blood Client" };

export default function At() {
  return (
    <main>
      <Hackathon />
    </main>
  );
}
