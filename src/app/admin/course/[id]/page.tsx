import CoursePage from "@/components/admin/CoursePage";

export const metadata = { title: "Course · Exam admin" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <CoursePage id={Number((await params).id)} />;
}
