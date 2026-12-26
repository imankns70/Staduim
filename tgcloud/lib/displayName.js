// Keep the public leaderboard name consistent across every ranking surface.
export function displayNameSql(user = 'u') {
  return `COALESCE(
    NULLIF(BTRIM(${user}.display_name), ''),
    NULLIF('@' || NULLIF(BTRIM(${user}.username), ''), '@'),
    NULLIF(BTRIM(CONCAT_WS(' ', NULLIF(BTRIM(${user}.first_name), ''), NULLIF(BTRIM(${user}.last_name), ''))), ''),
    'بازیکن-' || RIGHT(${user}.user_id::text, 4)
  )`;
}
