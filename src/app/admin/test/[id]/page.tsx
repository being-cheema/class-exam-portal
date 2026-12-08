import { Suspense } from "react";
import TestPage from "@/components/admin/TestPage";

export const metadata = { title: "Test · Exam admin" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  return <Suspense><TestPage id={id} /></Suspense>;
}
