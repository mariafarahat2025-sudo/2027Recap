// Seasonal theme helper: the current season decides the look of the whole app.
export function seasonOf(dateStr) {
  const month = Number(String(dateStr || '').slice(5, 7)) || new Date().getMonth() + 1;
  if (month >= 3 && month <= 5) {
    return {
      key: 'spring',
      label: 'Spring',
      emoji: '🌸',
      tagline: 'Fresh starts, fresh seconds',
      themeColor: '#0a1a10',
    };
  }
  if (month >= 6 && month <= 8) {
    return {
      key: 'summer',
      label: 'Summer',
      emoji: '🌞',
      tagline: 'Long days, short clips',
      themeColor: '#1a1010',
    };
  }
  if (month >= 9 && month <= 11) {
    return {
      key: 'autumn',
      label: 'Autumn',
      emoji: '🍂',
      tagline: 'Golden hour, every day',
      themeColor: '#170d08',
    };
  }
  return {
    key: 'winter',
    label: 'Winter',
    emoji: '❄️',
    tagline: 'Cozy nights, bright memories',
    themeColor: '#070b1c',
  };
}
