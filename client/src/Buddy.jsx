// Our own mascot. It watches you type and covers its eyes for the password.
export default function Buddy({ look = 0, shy = false, happy = false }) {
  const dx = Math.max(-5, Math.min(5, look));
  return (
    <svg className={'buddy' + (shy ? ' shy' : '') + (happy ? ' happy' : '')} viewBox="0 0 200 180" aria-hidden="true">
      <ellipse className="shadow" cx="100" cy="170" rx="52" ry="7" fill="#0000001f" />
      <g className="bob">
        <path d="M100 22c44 0 74 27 74 64s-30 64-74 64c-10 0-19-1-28-4l-32 14 9-29C35 118 26 103 26 86c0-37 30-64 74-64z" fill="#fff" stroke="#17171a" strokeWidth="5" strokeLinejoin="round" />
        <path className="sprout" d="M100 22c-2-10 4-18 14-18-1 10-6 16-14 18z" fill="#25c26e" stroke="#17171a" strokeWidth="4" strokeLinejoin="round" />
        <ellipse cx="60" cy="103" rx="11" ry="7" fill="#ff9db5" /><ellipse cx="140" cy="103" rx="11" ry="7" fill="#ff9db5" />
        <g className="eyes" transform={`translate(${dx} 0)`}>
          <ellipse cx="77" cy="82" rx="8" ry="11" fill="#17171a" /><ellipse cx="123" cy="82" rx="8" ry="11" fill="#17171a" />
          <circle cx="80" cy="77" r="3" fill="#fff" /><circle cx="126" cy="77" r="3" fill="#fff" />
        </g>
        {happy ? <path d="M84 104q16 24 32 0z" fill="#ff5c7c" stroke="#17171a" strokeWidth="4" strokeLinejoin="round" />
          : <path d="M88 106q12 12 24 0" fill="none" stroke="#17171a" strokeWidth="5" strokeLinecap="round" />}
        <g className="hand left"><circle cx="46" cy="132" r="16" fill="#ffd9a8" stroke="#17171a" strokeWidth="4" />
          <path d="M40 119v9M52 119v9" stroke="#17171a" strokeWidth="3" strokeLinecap="round" /></g>
        <g className="hand right"><circle cx="154" cy="132" r="16" fill="#ffd9a8" stroke="#17171a" strokeWidth="4" />
          <path d="M148 119v9M160 119v9" stroke="#17171a" strokeWidth="3" strokeLinecap="round" /></g>
      </g>
    </svg>
  );
}

// Things drifting across the yellow. Purely decoration.
export const Sky = () => (
  <div className="sky" aria-hidden="true">
    {['💬', '💛', '✨', '🔒', '💌', '⭐', '😊', '🎈', '💜', '✨', '💬', '🌸'].map((t, i) => <span key={i} className={'drifter d' + i}>{t}</span>)}
  </div>
);
