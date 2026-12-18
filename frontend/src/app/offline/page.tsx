export const metadata = { title: "Offline | Dazu Errands" };

export default function OfflinePage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-3xl font-bold tracking-tight">You&apos;re offline</h1>
      <p className="max-w-sm text-zinc-600 dark:text-zinc-400">
        Dazu Errands needs a connection to book and track errands. Check your data or Wi-Fi and try again.
      </p>
      {/* A plain link on purpose: it forces a full page load, which is what we want when coming back online. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="rounded-lg bg-brand px-5 py-2.5 font-medium text-white">
        Try again
      </a>
    </main>
  );
}
