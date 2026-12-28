import { expect, test, type Browser, type Page, type WebSocketRoute } from '@playwright/test';

async function signUp(browser: Browser, name: string, setup?: (p: Page) => Promise<void>): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await setup?.(page);
  page.on('pageerror', (e) => { throw e; });
  await page.goto('/');
  await page.getByText('게스트로 시작').click();
  await page.getByLabel('감독 이름').fill(name);
  await page.getByText('선수단 받고 시작하기').click();
  await expect(page.getByText('온라인', { exact: false }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.lobby')).toBeVisible();
  return page;
}
const coins = async (p: Page) => Number((await p.locator('.topbar .coin').innerText()).replace(/\D/g, ''));

test('친구 등록 → 초대 → 1대1 경기 → 새로고침 재접속 → 기권 결과', async ({ browser }) => {
  const [a, b] = await Promise.all([signUp(browser, '홈감독'), signUp(browser, '원정감독')]);
  await b.getByRole('link', { name: '친구', exact: true }).click();
  const code = (await b.locator('.code').innerText()).slice(0, 8);
  await a.getByRole('link', { name: '친구', exact: true }).click();
  await a.getByLabel('친구 코드 입력').fill(code);
  await a.getByRole('button', { name: '친구 요청' }).click();
  await b.getByRole('button', { name: '수락' }).click();

  // A 가 초대하고 B 는 알림에서 바로 입장한다
  await a.getByRole('button', { name: '대전 초대' }).click();
  await expect(a.getByRole('button', { name: '경기 시작' })).toBeDisabled();
  await b.getByRole('button', { name: '입장' }).click();
  await b.getByRole('button', { name: '준비 완료' }).click();
  await a.getByRole('button', { name: '경기 시작' }).click();
  await Promise.all([a, b].map((p) => expect(p.locator('.score')).toBeVisible()));
  await expect(a.locator('.ping')).toHaveText(/\d+ms/);

  // 서로 다른 화면에 같은 점수가 보인다 (서브를 넣지 않으면 8초 초과로 첫 득점이 난다)
  const score = (p: Page) => p.locator('.score-team b').allInnerTexts();
  await expect.poll(async () => (await score(a)).map(Number).reduce((x, y) => x + y, 0), { timeout: 25_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await score(a)).join() === (await score(b)).join()).toBe(true);

  // B 새로고침 → A 에 안내 → 같은 경기로 복귀
  await b.reload();
  await expect(b).toHaveURL(/\/match/);
  await expect(b.locator('.score')).toBeVisible();
  await expect.poll(async () => (await score(a)).join() === (await score(b)).join()).toBe(true);

  // B 기권 → A 승리와 보상
  b.on('dialog', (d) => void d.accept());
  await b.getByRole('button', { name: /메뉴/ }).click();
  await b.getByRole('button', { name: '기권하고 나가기' }).click();
  await expect(a.getByRole('heading', { name: '승리' })).toBeVisible();
  await expect(b.getByRole('heading', { name: '패배' })).toBeVisible();
  await expect.poll(() => coins(a)).toBe(13_200);
  expect(await coins(b)).toBe(12_000);
});

test('스카우트와 직접 영입, 자동 편성 저장', async ({ browser }) => {
  const p = await signUp(browser, '영입감독');
  await p.getByRole('link', { name: '선수 영입' }).click();
  await p.getByRole('button', { name: /1,000 스카우트/ }).click();
  await p.getByRole('button', { name: '확인' }).click();
  await expect.poll(() => coins(p)).toBeLessThan(12_000);
  await p.getByRole('radio', { name: '직접 영입' }).click();
  await p.getByLabel('포지션').selectOption('S');
  await p.getByLabel('등급').selectOption('GOLD');
  await p.getByLabel('정렬').selectOption('price');
  await p.locator('.pcard:not(.is-dim)').first().click();
  const before = await coins(p);
  await p.getByRole('button', { name: /영입하기/ }).click();
  await expect.poll(() => coins(p)).toBeLessThan(before);
  await p.getByRole('link', { name: '팀 편성' }).click();
  await p.getByRole('button', { name: '자동 편성' }).click();
  await p.getByRole('button', { name: '저장', exact: true }).click();
  await expect(p.getByRole('button', { name: '저장됨' })).toBeVisible();
  // 규칙 위반 라인업은 저장 버튼이 잠긴다
  await p.locator('.spot').first().click();
  await p.getByRole('button', { name: '이 자리 비우기' }).click();
  await expect(p.getByRole('button', { name: '저장', exact: true })).toBeDisabled();
  await expect(p.getByText('선발은 정확히 6명', { exact: false })).toBeVisible();
});

test('AI 대전은 서버에서 진행되고 조작이 반영된다', async ({ browser }) => {
  test.setTimeout(120_000); // 랠리에 따라 내 서브 차례가 40초 넘게 걸리기도 한다
  const p = await signUp(browser, '도전감독');
  await p.getByRole('button', { name: 'AI 대전' }).click();
  await p.getByRole('button', { name: '경기 시작' }).click();
  await expect(p.locator('.score')).toBeVisible();
  // 내 서브 차례가 되면 힘을 모아 서브한다
  await expect(p.locator('.cue-serveCharge')).toBeVisible({ timeout: 90_000 });
  await p.mouse.move(640, 300);
  await p.mouse.down();
  await expect(p.locator('.power')).toBeVisible();
  await p.mouse.up();
  await expect(p.locator('.power')).toBeHidden();
  await p.keyboard.press('Tab');
  await expect(p.getByRole('dialog', { name: '선수 교체' })).toBeVisible();
});

test('코드 입장 후 회선이 끊긴 사이 경기가 끝나도, 다시 연결되면 결과 화면으로 간다', async ({ browser }) => {
  let blocked = false;
  const open = new Set<WebSocketRoute>();
  const [a, b] = await Promise.all([signUp(browser, '남은감독'), signUp(browser, '끊긴감독', (p) => p.routeWebSocket(/socket\.io/, async (ws) => {
    if (blocked) { await ws.close(); return; }
    ws.connectToServer(); open.add(ws);
  }))]);
  await a.getByRole('link', { name: '멀티플레이' }).click();
  await a.getByRole('button', { name: '방 만들기' }).click();
  await a.getByRole('button', { name: '만들기', exact: true }).click();
  const code = (await a.locator('.room-foot .code').innerText()).slice(0, 6);
  await b.getByRole('link', { name: '멀티플레이' }).click();
  await b.getByLabel('방 코드로 입장').fill(code);
  await b.getByRole('button', { name: '입장', exact: true }).first().click();
  await b.getByRole('button', { name: '준비 완료' }).click();
  await a.getByRole('button', { name: '경기 시작' }).click();
  await Promise.all([a, b].map((p) => expect(p.locator('.score')).toBeVisible()));

  blocked = true;
  for (const ws of open) await ws.close();
  await a.waitForTimeout(1000);
  a.on('dialog', (d) => void d.accept());
  await a.getByRole('button', { name: /메뉴/ }).click();
  await a.getByRole('button', { name: '기권하고 나가기' }).click();
  await expect(a.getByRole('heading', { name: '패배' })).toBeVisible();
  blocked = false;
  await expect(b.getByRole('heading', { name: '승리' })).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => coins(b)).toBe(13_200);
});
