/** "Tufts Women's Soccer": the school's short name before the team's, as the card says it. */
export const teamLabel = (team: { name: string; college: { name: string } }) => {
  const school = team.college.name.replace(/\s+University$/i, '').trim();
  return team.name.toLowerCase().includes(school.toLowerCase())
    ? team.name
    : `${school} ${team.name}`;
};
