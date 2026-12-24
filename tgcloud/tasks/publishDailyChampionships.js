// Retired. Only Cloudflare's scheduled Worker may publish the daily digest.
export default async function publishDailyChampionships() {
  return { status: 'disabled' };
}
