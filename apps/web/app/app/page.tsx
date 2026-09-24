import { LearningDashboard } from "@/components/dashboard/learning-dashboard";

export default function AppPage() {
  return (
    <main className="min-h-screen">
      <header className="flex items-center justify-between border-b border-neutral-200 px-8 py-4 dark:border-neutral-800">
        <span className="font-semibold tracking-tight">PT</span>
        <span className="text-sm text-neutral-500">
          Session identity and sign-out arrive with the auth core slice
        </span>
      </header>
      <LearningDashboard />
    </main>
  );
}
