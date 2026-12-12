import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../app.js';

let api;

before(async () => {
   api = await startServer({ port: 0, dbPath: ':memory:', exposeErrors: true });
});

after(() => api.close());

/** Tiny fetch wrapper that keeps a cookie jar per client. */
const client = () => {
   let cookie = '';
   return async (method, path, body, headers = {}) => {
      const res = await fetch(`${api.url}/api/v1${path}`, {
         method,
         headers: { 'content-type': 'application/json', ...(cookie && { cookie }), ...headers },
         body: body === undefined ? undefined : JSON.stringify(body)
      });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return { status: res.status, body: await res.json() };
   };
};

const alice = client();
const bob = client();
let games;

test('anonymous validate returns no user', async () => {
   const { status, body } = await client()('GET', '/auth/validate');
   assert.equal(status, 200);
   assert.equal(body.user, null);
   assert.equal(body.hasUsers, false, 'fresh database has no users');
});

test('protected routes require login', async () => {
   const { status, body } = await client()('GET', '/games');
   assert.equal(status, 401);
   assert.equal(body.auth, false);
});

test('register validates input and rejects duplicates case-insensitively', async () => {
   assert.equal((await alice('POST', '/auth/register', { username: 'alice' })).status, 400);

   const created = await alice('POST', '/auth/register', {
      displayname: 'Alice',
      username: 'alice',
      password: 'secret1',
      isAdmin: true
   });
   assert.equal(created.status, 201);
   assert.equal(created.body.user.isAdmin, false, 'isAdmin must not be settable by the client');
   assert.equal(created.body.user.password, undefined);

   const dup = await bob('POST', '/auth/register', { displayname: 'X', username: 'ALICE', password: 'secret1' });
   assert.equal(dup.status, 409);

   assert.equal((await bob('POST', '/auth/register', { displayname: 'Bob', username: 'bob', password: 'secret2' })).status, 201);
});

test('login is exact-match and case-insensitive', async () => {
   const anon = client();
   assert.equal((await anon('POST', '/auth/login', { username: 'ali', password: 'secret1' })).status, 401);
   assert.equal((await anon('POST', '/auth/login', { username: '.*', password: 'secret1' })).status, 401);
   assert.equal((await anon('POST', '/auth/login', { username: 'alice', password: 'wrong' })).status, 401);

   const ok = await anon('POST', '/auth/login', { username: 'ALICE', password: 'secret1' });
   assert.equal(ok.status, 200);
   assert.equal((await anon('GET', '/auth/validate')).body.user.username, 'alice');
   assert.equal((await client()('GET', '/auth/validate')).body.hasUsers, true);
});

test('games are seeded', async () => {
   const { status, body } = await alice('GET', '/games');
   assert.equal(status, 200);
   games = Object.fromEntries(body.games.map(g => [g.name, g.id]));
   assert.deepEqual(Object.keys(games), ['War', 'Blackjack', 'Poker', 'Cribbage']);
});

test('only admins can add games', async () => {
   assert.equal((await alice('POST', '/games', { name: 'Hearts' })).status, 403);
});

test('stats accumulate per user and ignore a spoofed userId', async () => {
   await alice('POST', '/stats', { gameId: games.Poker, win: true, descriptor: 'Hands', userId: 999 });
   await alice('POST', '/stats', { gameId: games.Poker, win: false, descriptor: 'Hands' });

   const { body } = await alice('GET', '/stats');
   assert.equal(body.stats.length, 1);
   assert.equal(body.stats[0].game.name, 'Poker');
   assert.equal(body.stats[0].totalPlayed, 2);
   assert.equal(body.stats[0].totalWon, 1);
   assert.equal(body.stats[0].descriptor, 'Hands');

   assert.equal((await bob('GET', '/stats')).body.stats.length, 0);
   assert.equal((await alice('POST', '/stats', { gameId: 12345, win: true })).status, 400);
});

test('saved games: create, list, load, update, delete, with ownership checks', async () => {
   const card = { code: 'AS', image: 'x.png', images: { svg: 'x.svg', png: 'x.png' }, value: 'ACE', suit: 'SPADES', _id: 'drop' };
   const created = await alice('POST', '/saved', {
      game: games.War,
      user: 999,
      playerCards: [card],
      computerCards: [card, card]
   });
   assert.equal(created.status, 201);
   const { id } = created.body.savedGame;
   assert.equal(created.body.savedGame.user.username, 'alice');
   assert.equal(created.body.savedGame.playerCards[0]._id, undefined);

   const list = await alice('GET', '/saved');
   assert.equal(list.body.savedGames.length, 1);
   assert.equal(list.body.savedGames[0].game.name, 'War');
   assert.equal(list.body.savedGames[0].user.displayname, 'Alice');

   assert.equal((await bob('GET', `/saved/${id}`)).status, 404, "bob can't read alice's game");
   assert.equal((await bob('POST', `/saved/update/${id}`, { bank: 1 })).status, 404);
   assert.equal((await bob('DELETE', `/saved/${id}`)).status, 404);

   const updated = await alice('POST', `/saved/update/${id}`, { playerCards: [], computerCards: [card] });
   assert.equal(updated.body.savedGame.playerCards.length, 0);
   assert.equal(updated.body.savedGame.computerCards.length, 1);

   const poker = await alice('POST', '/saved', { game: games.Poker, bank: '750', bet: 25 });
   assert.equal(poker.body.savedGame.bank, 750);
   const pokerUpdated = await alice('POST', `/saved/update/${poker.body.savedGame.id}`, { bank: 900 });
   assert.equal(pokerUpdated.body.savedGame.bet, 25, 'fields not sent are kept');

   assert.equal((await alice('DELETE', `/saved/${id}`)).status, 200);
   assert.equal((await alice('GET', `/saved/${id}`)).status, 404);
   assert.equal((await alice('GET', '/saved/abc')).status, 404);
});

test('update profile and change password', async () => {
   const upd = await bob('POST', '/auth/user/update', { user: { displayname: 'Robert', username: 'bob' } });
   assert.equal(upd.body.user.displayname, 'Robert');
   assert.equal((await bob('POST', '/auth/user/update', { user: { displayname: 'R', username: 'Alice' } })).status, 409);

   assert.equal((await bob('POST', '/auth/user/password', { auth: { currentPassword: 'nope', newPassword: 'newpass' } })).status, 400);
   assert.equal((await bob('POST', '/auth/user/password', { auth: { currentPassword: 'secret2', newPassword: 'newpass' } })).status, 200);
   assert.equal((await client()('POST', '/auth/login', { username: 'bob', password: 'newpass' })).status, 200);
});

test('logout clears the session', async () => {
   await bob('GET', '/auth/logout');
   assert.equal((await bob('GET', '/games')).status, 401);
});

test('unknown API routes return JSON 404', async () => {
   const { status, body } = await alice('GET', '/nope');
   assert.equal(status, 404);
   assert.equal(body.success, false);
});
