export default function OfflinePage() {
  return (
    <main className="min-h-screen bg-void text-phosphor font-mono flex items-center justify-center p-6">
      <div className="max-w-md border border-amber/40 p-6">
        <p className="text-amber text-xs uppercase tracking-widest">[OFFLINE]</p>
        <h1 className="mt-4 text-xl uppercase tracking-wider">TILES is cached.</h1>
        <p className="mt-3 text-sm text-phosphor/60 leading-relaxed">
          The app shell is available offline. Open /reader to scan a card or /studio to
          build one. No network is required for encode, scan, verify, or read.
        </p>
        <a
          href="/reader"
          className="mt-5 inline-flex min-h-12 items-center border border-phosphor/40 px-4 text-xs uppercase tracking-widest text-phosphor"
        >
          ► OPEN READER
        </a>
      </div>
    </main>
  );
}
