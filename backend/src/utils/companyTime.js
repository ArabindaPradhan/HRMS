async function getCompanyTimezone(client) {
  const result = await client.query(`SELECT company_timezone FROM hr_policies WHERE id = 1`);
  return result.rows[0]?.company_timezone || 'Asia/Kolkata';
}

async function getCompanyToday(client) {
  const timezone = await getCompanyTimezone(client);
  const result = await client.query(`SELECT to_char((NOW() AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS work_date`, [timezone]);
  return { timezone, workDate: result.rows[0].work_date };
}

function isValidTimezone(timezone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

module.exports = { getCompanyTimezone, getCompanyToday, isValidTimezone };
