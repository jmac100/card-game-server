import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../app.js';
import { getDb } from '../db/index.js';

let api;

before(async () => {
   api = await startServer({ port: 0, dbPath: ':memory:', exposeErrors: true });
});

after(() => api.close());

const call = async (method, path, body) => {
   const res = await fetch(`${api.url}/api/v1${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
   });
   return { status: res.status, body: await res.json() };
};

let games;
let profile;

test('refuses to listen on a non-loopback address', () => {
   assert.throws(() => startServer({ host: '0.0.0.0', port: 0, dbPath: ':memory:' }), /only listens on this computer/);
});

test('a fresh database gets a default profile, with no login', async () => {
   const { status, body } = await call('GET', '/profile');
   assert.equal(status, 200);
   assert.equal(body.profile.displayname, 'Player');
   assert.equal(body.profile.password, undefined);
   profile = body.profile;
});

test('the existing (migrated) user is the profile, so its data is kept', async () => {
   // Simulate a second, non-admin user row left over from the old multi-user app.
   getDb().prepare("INSERT INTO users (displayname, username, password) VALUES ('Other', 'other', 'x')").run();
   assert.equal((await call('GET', '/profile')).body.profile.id, profile.id);
});

test('screen name can be changed and is validated', async () => {
   assert.equal((await call('PUT', '/profile', { displayname: '   ' })).status, 400);
   assert.equal((await call('PUT', '/profile', { displayname: 'x'.repeat(41) })).status, 400);

   const { status, body } = await call('PUT', '/profile', { displayname: '  Jim  ' });
   assert.equal(status, 200);
   assert.equal(body.profile.displayname, 'Jim');
   assert.equal((await call('GET', '/profile')).body.profile.displayname, 'Jim');
});

test('games are seeded and read-only', async () => {
   const { status, body } = await call('GET', '/games');
   assert.equal(status, 200);
   games = Object.fromEntries(body.games.map(g => [g.name, g.id]));
   assert.deepEqual(Object.keys(games), ['War', 'Blackjack', 'Poker', 'Cribbage', 'Solitaire', '2 Player Cribbage']);
   assert.equal((await call('POST', '/games', { name: 'Hearts' })).status, 404);
});

test('stats accumulate per game', async () => {
   await call('POST', '/stats', { gameId: games.Poker, win: true, descriptor: 'Hands' });
   await call('POST', '/stats', { gameId: games.Poker, win: false, descriptor: 'Hands' });
   await call('POST', '/stats', { gameId: games.War, win: true });

   const { body } = await call('GET', '/stats');
   const poker = body.stats.find(s => s.game.name === 'Poker');
   assert.equal(poker.totalPlayed, 2);
   assert.equal(poker.totalWon, 1);
   assert.equal(poker.descriptor, 'Hands');
   assert.equal(body.stats.find(s => s.game.name === 'War').descriptor, 'Games');

   assert.equal((await call('POST', '/stats', { gameId: 12345, win: true })).status, 400);
});

test('a win can set a best score and a fastest time; losses and worse games leave them alone', async () => {
   const post = async body => (await call('POST', '/stats', { gameId: games.Solitaire, ...body })).body;

   let res = await post({ win: false, score: 9999, seconds: 5 });
   assert.equal(res.stat.bestScore, null, 'a loss never sets a best');
   assert.equal(res.stat.bestTime, null);
   assert.deepEqual(res.records, { score: false, time: false });

   res = await post({ win: true, score: 4000, seconds: 300 });
   assert.deepEqual([res.stat.bestScore, res.stat.bestTime], [4000, 300]);
   assert.deepEqual(res.records, { score: true, time: true });

   res = await post({ win: true, score: 5000, seconds: 400 }); // better score, slower
   assert.deepEqual([res.stat.bestScore, res.stat.bestTime], [5000, 300]);
   assert.deepEqual(res.records, { score: true, time: false });

   res = await post({ win: true, score: 100, seconds: 120 }); // worse score, faster
   assert.deepEqual([res.stat.bestScore, res.stat.bestTime], [5000, 120]);
   assert.deepEqual(res.records, { score: false, time: true });

   res = await post({ win: true }); // a win without a score (other games) keeps the bests
   assert.deepEqual([res.stat.bestScore, res.stat.bestTime], [5000, 120]);

   res = await post({ win: true, score: -5, seconds: 'fast' }); // junk is ignored
   assert.deepEqual([res.stat.bestScore, res.stat.bestTime, res.stat.totalWon, res.stat.totalPlayed], [5000, 120, 5, 6]);
});

test('stats can be reset for one game or all games', async () => {
   assert.equal((await call('DELETE', '/stats/12345')).status, 404);

   const one = await call('DELETE', `/stats/${games.Poker}`);
   assert.equal(one.body.removed, 1);
   assert.deepEqual((await call('GET', '/stats')).body.stats.map(s => s.game.name), ['War', 'Solitaire']);

   const all = await call('DELETE', '/stats');
   assert.equal(all.body.removed, 2);
   assert.equal((await call('GET', '/stats')).body.stats.length, 0);
});

test('saved games: create, list, load, update, delete', async () => {
   const card = { code: 'AS', image: 'x.png', images: { svg: 'x.svg', png: 'x.png' }, value: 'ACE', suit: 'SPADES', _id: 'drop' };
   const created = await call('POST', '/saved', { game: games.War, playerCards: [card], computerCards: [card, card] });
   assert.equal(created.status, 201);
   const { id } = created.body.savedGame;
   assert.equal(created.body.savedGame.user.displayname, 'Jim');
   assert.equal(created.body.savedGame.playerCards[0]._id, undefined);

   const list = await call('GET', '/saved');
   assert.equal(list.body.savedGames.length, 1);
   assert.equal(list.body.savedGames[0].game.name, 'War');

   const updated = await call('POST', `/saved/update/${id}`, { playerCards: [], computerCards: [card] });
   assert.equal(updated.body.savedGame.playerCards.length, 0);
   assert.equal(updated.body.savedGame.computerCards.length, 1);

   const poker = await call('POST', '/saved', { game: games.Poker, bank: '750', bet: 25 });
   assert.equal(poker.body.savedGame.bank, 750);
   const pokerUpdated = await call('POST', `/saved/update/${poker.body.savedGame.id}`, { bank: 900 });
   assert.equal(pokerUpdated.body.savedGame.bet, 25, 'fields not sent are kept');

   assert.equal((await call('POST', '/saved', { game: 999 })).status, 400);
   assert.equal((await call('DELETE', `/saved/${id}`)).status, 200);
   assert.equal((await call('GET', `/saved/${id}`)).status, 404);
   assert.equal((await call('GET', '/saved/abc')).status, 404);
});

test('the old login routes are gone and unknown routes return JSON 404', async () => {
   assert.equal((await call('POST', '/auth/login', { username: 'x', password: 'y' })).status, 404);
   const { status, body } = await call('GET', '/nope');
   assert.equal(status, 404);
   assert.equal(body.success, false);
});
