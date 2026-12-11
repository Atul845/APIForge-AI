const methodColors = {
  GET: 'bg-blue-900 text-blue-300 border-blue-700',
  POST: 'bg-green-900 text-green-300 border-green-700',
  PUT: 'bg-yellow-900 text-yellow-300 border-yellow-700',
  PATCH: 'bg-yellow-900 text-yellow-300 border-yellow-700',
  DELETE: 'bg-red-900 text-red-300 border-red-700',
  ALL: 'bg-gray-800 text-gray-300 border-gray-600'
};

export function MethodBadge({ method }) {
  const cls = methodColors[method] || methodColors.ALL;
  return (
    <span className={`inline-block px-2 py-0.5 rounded text-xs font-mono font-semibold border ${cls}`}>
      {method}
    </span>
  );
}

export function StatusBadge({ children, tone = 'neutral' }) {
  const tones = {
    neutral: 'bg-gray-800 text-gray-300 border-gray-600',
    good: 'bg-green-900 text-green-300 border-green-700',
    bad: 'bg-red-900 text-red-300 border-red-700',
    warn: 'bg-yellow-900 text-yellow-300 border-yellow-700'
  };
  return (
    <span className={`inline-block px-2 py-0.5 rounded text-xs border ${tones[tone]}`}>{children}</span>
  );
}
