// Fælles "nu", så tal som Lærer/Forfaldne følger med tiden uden at der sker andet i appen.
export const clock = $state({ now: new Date() });
if (typeof window !== 'undefined') setInterval(() => (clock.now = new Date()), 30_000);
