import { HealthStatus } from "@/components/HealthStatus";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-4xl font-bold tracking-tight">Dazu Errands</h1>
      <p className="max-w-md text-lg text-zinc-600 dark:text-zinc-400">
        Trusted errands and deliveries in Nairobi. Verified runners, built-in safety.
      </p>
      <p className="text-sm text-zinc-400">Stage 1 prototype: placeholder home page.</p>
      <HealthStatus />
    </main>
  );
}
