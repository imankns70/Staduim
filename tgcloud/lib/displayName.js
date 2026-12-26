// Keep the public leaderboard name consistent across every ranking surface.
// Use SQL supported by both PostgreSQL (Production) and SQLite (the test mirror).
export function displayNameSql(user = 'u') {
  const id = `CAST(${user}.user_id AS TEXT)`;
  return `COALESCE(
    NULLIF(TRIM(${user}.display_name), ''),
    NULLIF('@' || NULLIF(TRIM(${user}.username), ''), '@'),
    NULLIF(TRIM(COALESCE(${user}.first_name, '') || ' ' || COALESCE(${user}.last_name, '')), ''),
    'بازیکن-' || SUBSTR(${id}, CASE WHEN LENGTH(${id}) > 4 THEN LENGTH(${id}) - 3 ELSE 1 END, 4)
  )`;
}
