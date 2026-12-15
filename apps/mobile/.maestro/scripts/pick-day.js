// A bookable day in the next few days: at least 2 days ahead (so today's late hours never matter)
// and not Sunday, when the demo salon is closed. Stays within the first chips of the day strip.
var d = new Date(Date.now() + 2 * 86400000);
if (d.getUTCDay() === 0) d = new Date(d.getTime() + 86400000);
var iso = d.toISOString().slice(0, 10);
output.day = iso;
