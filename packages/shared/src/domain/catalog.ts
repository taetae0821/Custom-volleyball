import type { Gender, PlayerCardDoc, PlayerDoc, Stats, TeamDoc } from './types';
import { STAT_KEYS } from './types';
import type { TraitId } from './traits';
import { gradeFor, overallFor, priceFor } from './ratings';
import { ROSTER } from './roster';

export const SEASONS = ['25-26', '26-27'] as const;

/** [구단 코드, 이름, 주 색상, 보조 색상]. 로고와 마스코트는 쓰지 않고 색도 게임용으로 정한 값이다. */
const CLUBS: [string, string, string, string][] = [
  ['1001', '대한항공', '#0a5fb4', '#ffffff'],
  ['1002', '삼성화재', '#1d3f94', '#ffffff'],
  ['1004', 'KB손해보험', '#f5b400', '#2b2320'],
  ['1005', '현대캐피탈', '#123a5e', '#ffffff'],
  ['1006', '한국전력', '#d8232f', '#ffffff'],
  ['1008', 'OK저축은행', '#f26a1b', '#1b1b1f'],
  ['1009', '우리카드', '#1378c8', '#ffffff'],
  ['2001', '현대건설', '#0f7a4d', '#ffd84a'],
  ['2002', '한국도로공사', '#173f8a', '#ffb81c'],
  ['2003', '정관장', '#c8102e', '#ffffff'],
  ['2004', '흥국생명', '#e5388c', '#ffffff'],
  ['2005', 'GS칼텍스', '#00a19a', '#ffffff'],
  ['2006', 'IBK기업은행', '#1c4fa1', '#ffffff'],
  ['2007', '페퍼저축은행', '#e0312a', '#1b1b1f'],
  ['2008', 'SOOP', '#1f4fff', '#ffffff'],
];
const genderOf = (club: string): Gender => (club.startsWith('1') ? 'M' : 'F');

export interface Catalog {
  teams: TeamDoc[];
  players: PlayerDoc[];
  cards: PlayerCardDoc[];
}

function build(): Catalog {
  const teams = CLUBS.map(([code, name, primaryColor, secondaryColor]): TeamDoc => ({
    id: `club-${code}`, name, shortName: name, gender: genderOf(code), primaryColor, secondaryColor, fictional: false,
  }));
  const clubName = new Map(CLUBS.map(([code, name]) => [code, name]));
  const players: PlayerDoc[] = [];
  const cards: PlayerCardDoc[] = [];
  for (const [code, name, club, position, jerseyNumber, heightCm, nationality, now, nowTraits, last] of ROSTER) {
    const player: PlayerDoc = { id: `kovo-${code}`, name, gender: genderOf(club), nationality, position, heightCm, photoUrl: null, fictional: false };
    players.push(player);
    const add = (season: string, team: string, values: number[], traits: TraitId[]): void => {
      const stats = Object.fromEntries(STAT_KEYS.map((k, i) => [k, values[i]])) as unknown as Stats;
      const overall = overallFor(position, stats);
      cards.push({
        id: `${player.id}-${season}`, playerId: player.id, name, gender: player.gender, nationality, position, heightCm, photoUrl: null,
        teamId: `club-${team}`, teamName: clubName.get(team) ?? '', season, grade: gradeFor(overall), jerseyNumber, overall, stats, traits: [...traits],
        price: priceFor(overall),
      });
    };
    if (last) add('25-26', last[0], last[1], last[2]);
    add('26-27', club, now, nowTraits);
  }
  return { teams, players, cards };
}

let cached: Catalog | null = null;
export function getCatalog(): Catalog {
  cached ??= build();
  return cached;
}
