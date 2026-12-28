import type { Gender, PlayerCardDoc, PlayerDoc, Position, Stats, StatKey, TeamDoc } from './types';
import { STAT_KEYS } from './types';
import { gradeFor, overallFor, priceFor } from './ratings';
import { Rng } from './rng';

/**
 * 테스트용 가상 데이터.
 * 실존 선수의 이름/사진/구단 로고/기록은 사용 권한이 확인되지 않아 전혀 쓰지 않는다.
 * 권한을 확보하면 같은 스키마로 Firestore 에 넣기만 하면 된다. (docs/DATA_LICENSING.md)
 */
export const SEASONS = ['25-26', '26-27'] as const;

const TEAM_SEEDS: [string, string, string, string][] = [
  ['한강 웨이브', '한강', '#1f6feb', '#ffffff'],
  ['백두 타이거즈', '백두', '#e4572e', '#111827'],
  ['다도해 돌핀스', '다도해', '#00a6a6', '#ffffff'],
  ['설악 이글스', '설악', '#7a3ff2', '#ffffff'],
  ['새벽 코메츠', '새벽', '#f2b705', '#111827'],
  ['솔빛 가디언즈', '솔빛', '#1b9e5a', '#ffffff'],
];

const SURNAMES = ['강', '고', '곽', '남', '도', '류', '마', '문', '민', '방', '배', '백', '변', '서', '선우', '소', '송', '신', '심', '안', '양', '여', '연', '오', '우', '원', '유', '육', '윤', '은', '인', '임', '장', '전', '정', '제갈', '조', '주', '지', '진', '차', '채', '천', '최', '추', '탁', '표', '하', '함', '현', '홍', '황보'];
const GIVEN_M = ['가람', '겨울찬', '나루', '단후', '도윤찬', '라온', '마루한', '무결', '바름', '범찬솔', '산들', '새찬', '서후람', '슬찬', '시우람', '아람찬', '여울찬', '온유찬', '우람솔', '이든찬', '정후람', '주안솔', '찬솔', '태오름', '푸름', '하람찬', '한결솔', '해찬솔', '휘람', '힘찬솔'];
const GIVEN_F = ['가온별', '고은솔', '나래빛', '노을빛', '다솜별', '달래솔', '도담별', '라엘빛', '마음별', '미르솔', '바다솔', '별하늘', '보늬솔', '봄솔', '새론빛', '소담별', '솔미르', '슬아별', '아라솔', '여름솔', '예솔빛', '은별솔', '이레솔', '초롱별', '큰별솔', '하늬솔', '한별빛', '해나래', '호수빛', '희나래'];

/** 포지션별 능력치 기준치 보정 */
const PROFILE: Record<Position, Partial<Record<StatKey, number>>> = {
  S: { toss: 11, attack: -16, block: -4, defense: 1, speed: 3, reaction: 4, jump: -5, receive: -6 },
  OH: { attack: 4, receive: 4, defense: 2, toss: -16, block: -5, jump: 2 },
  OP: { attack: 8, serve: 5, jump: 4, receive: -16, toss: -18, defense: -8, block: 1 },
  MB: { block: 9, attack: 3, jump: 3, receive: -22, toss: -20, defense: -15, serve: -6, speed: -3 },
  L: { receive: 9, defense: 9, speed: 4, reaction: 6, attack: -38, block: -45, toss: -4, serve: -20, jump: -14 },
};
const HEIGHT: Record<Gender, Record<Position, [number, number]>> = {
  M: { S: [184, 193], OH: [188, 199], OP: [193, 205], MB: [197, 208], L: [172, 183] },
  F: { S: [172, 181], OH: [176, 185], OP: [180, 190], MB: [183, 193], L: [162, 172] },
};
const SQUAD: Position[] = ['S', 'S', 'OH', 'OH', 'OH', 'OP', 'OP', 'MB', 'MB', 'MB', 'L', 'L'];

export interface Catalog {
  teams: TeamDoc[];
  players: PlayerDoc[];
  cards: PlayerCardDoc[];
}

function rollStats(rng: Rng, position: Position, base: number): Stats {
  const stats = {} as Stats;
  for (const k of STAT_KEYS) {
    const v = base + (PROFILE[position][k] ?? 0) + rng.gauss() * 3.5;
    stats[k] = Math.round(Math.min(98, Math.max(20, v)));
  }
  return stats;
}

function build(): Catalog {
  const rng = new Rng(20261228);
  const teams: TeamDoc[] = [];
  const players: PlayerDoc[] = [];
  const cards: PlayerCardDoc[] = [];
  const usedNames = new Set<string>();

  for (const gender of ['M', 'F'] as const) {
    TEAM_SEEDS.forEach(([name, shortName, primaryColor, secondaryColor], ti) => {
      const teamId = `${gender.toLowerCase()}-team-${ti + 1}`;
      teams.push({ id: teamId, name, shortName, gender, primaryColor, secondaryColor, fictional: true });
      SQUAD.forEach((position, si) => {
        let fullName = '';
        do {
          fullName = rng.pick(SURNAMES) + rng.pick(gender === 'M' ? GIVEN_M : GIVEN_F);
        } while (usedNames.has(fullName));
        usedNames.add(fullName);
        const [hMin, hMax] = HEIGHT[gender][position];
        const player: PlayerDoc = {
          id: `${teamId}-p${String(si + 1).padStart(2, '0')}`,
          name: fullName, gender, nationality: 'KOR', position,
          heightCm: rng.int(hMin, hMax), photoUrl: null, fictional: true,
        };
        players.push(player);
        // 스쿼드 앞순번일수록 주전급. 시즌 사이에 소폭 성장/하락한다.
        let base = 58 + rng.next() * rng.next() * 32 + (SQUAD.indexOf(position) === si ? 5 : 0);
        for (const season of SEASONS) {
          const stats = rollStats(rng, position, base);
          const overall = overallFor(position, stats);
          cards.push({
            id: `${player.id}-${season}`,
            playerId: player.id, name: player.name, gender, nationality: player.nationality,
            position, heightCm: player.heightCm, photoUrl: null, teamId, teamName: name,
            season, grade: gradeFor(overall), jerseyNumber: si + 1, overall, stats, price: priceFor(overall),
          });
          base += rng.gauss() * 2.5 + 0.5;
        }
      });
    });
  }
  return { teams, players, cards };
}

let cached: Catalog | null = null;
export function getCatalog(): Catalog {
  cached ??= build();
  return cached;
}
