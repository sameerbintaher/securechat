export function lastSeenText(p) {
  if (p.online) return 'Online';
  if (!p.lastSeen) return '';
  const min = Math.floor((Date.now() - new Date(p.lastSeen)) / 60000);
  if (min < 1) return 'Last seen just now';
  if (min < 60) return `Last seen ${min} min ago`;
  if (min < 1440) return `Last seen ${Math.floor(min / 60)} h ago`;
  return 'Last seen ' + new Date(p.lastSeen).toLocaleDateString([], { day: 'numeric', month: 'short' });
}
