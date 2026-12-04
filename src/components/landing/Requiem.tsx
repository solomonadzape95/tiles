const BEATS = [
  {
    year: '1974',
    title: 'We shrank libraries onto film.',
    body: 'Microfiche packed a newspaper onto a palm-sized sheet. Indestructible, cheap, and readable without a server. It died because the reader cost $5,000.',
  },
  {
    year: '2026',
    title: 'We moved everything to the cloud.',
    body: 'Half the links from ten years ago are already dead. Accounts get banned. Startups shut down. The file was never the artefact; the URL was.',
  },
  {
    year: 'NOW',
    title: 'Point the camera. Bring it back.',
    body: 'TILES is the file, the signature, and the reader in one printable sheet. No server. No link rot. No subscription. Just ink and a phone.',
  },
];

export function Requiem() {
  return (
    <section aria-label="Why TILES exists" className="border-b border-dim">
      <div className="mx-auto grid max-w-6xl grid-cols-1 md:grid-cols-3">
        {BEATS.map((beat, index) => (
          <article
            key={beat.year}
            className={`p-6 md:p-8 ${index < BEATS.length - 1 ? 'border-b border-dim md:border-b-0 md:border-r' : ''}`}
          >
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-amber">{beat.year}</p>
            <h2 className="mt-3 max-w-xs text-lg font-bold uppercase leading-tight tracking-wide text-phosphor">
              {beat.title}
            </h2>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-phosphor/60">{beat.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
