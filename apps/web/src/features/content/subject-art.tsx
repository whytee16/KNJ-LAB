import type { Subject } from '@knj/ui';

// Line drawings per subject, in currentColor (same motifs as SubjectTile, drawn larger).
export function SubjectArt({ subject, className }: { subject: Subject; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 160 96"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <g opacity="0.22" strokeWidth="1">
        {[16, 32, 48, 64, 80].map((y) => (
          <path key={y} d={`M8 ${y}h144`} />
        ))}
        {[24, 48, 72, 96, 120, 144].map((x) => (
          <path key={x} d={`M${x} 8v80`} />
        ))}
      </g>
      {subject === 'algebra' ? (
        <>
          <path d="M20 84V12M20 84h128" strokeWidth="1.6" />
          <path d="M28 80C60 78 76 26 140 16" strokeWidth="2.4" />
          <circle cx="98" cy="40" r="4" fill="currentColor" stroke="none" />
        </>
      ) : subject === 'geometry' ? (
        <>
          <path d="M36 80h92L36 18z" strokeWidth="2.4" />
          <path d="M36 68h12v12" strokeWidth="1.6" />
          <path d="M108 80a20 20 0 0 0-6-14" strokeWidth="1.6" />
        </>
      ) : (
        <>
          <path d="M20 80h124M20 80l116-52" strokeWidth="2" />
          <path d="m70 52 22-10 7 15-22 10z" strokeWidth="2.4" />
          <path d="M81 62v18" strokeWidth="1.6" strokeDasharray="3 4" />
        </>
      )}
    </svg>
  );
}
