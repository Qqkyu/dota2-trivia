import { readFile } from "node:fs/promises";
import { publicQuestionForRound } from "../../src/lib/public-question.mjs";
import { openPlaywrightBrowser } from "./playwright-browser.mjs";

const read = async (name) => JSON.parse(await readFile(new URL(`../../src/data/${name}.json`, import.meta.url)));
const [generated, shop, flash, order, aghanim, sound] = await Promise.all([
  read("questions.generated"),
  read("shopkeeper-questions"),
  read("flashback-questions"),
  read("value-order-questions"),
  read("aghanim-questions"),
  read("soundcheck-questions"),
]);
const examples = {
  classic: [generated.find((q) => q.kind === "mana-cost"), "trivia"],
  hero: [generated.find((q) => q.kind === "spell-owner"), "spell-link"],
  fog: [generated.find((q) => q.kind === "fogged-hero"), "fogged-vision"],
  echo: [generated.find((q) => q.kind === "hero-voice"), "echo-hunt"],
  quote: [generated.find((q) => q.kind === "hero-quote"), "quote-hunt"],
  aghanim: [aghanim[0], "aghanim-lab"],
  shop: [shop.find((q) => q.kind === "shopkeeper-build-result"), "shopkeeper"],
  recipe: [shop.find((q) => q.kind === "shopkeeper-real-recipe"), "shopkeeper"],
  freerecipe: [shop.find((q) => q.kind === "shopkeeper-real-recipe" && q.shopkeeper.recipeCost === 0), "shopkeeper"],
  shared: [shop.find((q) => q.kind === "shopkeeper-shared-part"), "shopkeeper"],
  upgrade: [shop.find((q) => q.kind === "shopkeeper-upgrade-path"), "shopkeeper"],
  year: [flash.find((q) => q.kind === "flashback-year"), "flashback"],
  flashchoice: [
    flash.filter((q) => q.kind === "flashback-choice").sort((a, b) => b.explanation.length - a.explanation.length)[0],
    "flashback",
  ],
  flashorder: [flash.find((q) => q.kind === "flashback-order"), "flashback"],
  order: [order[0], "order-up"],
  damageorder: [
    order.find((q) => q.id === "value-order:damage:07") ?? order.find((q) => q.kind === "value-order-damage"),
    "order-up",
  ],
  soundability: [sound.find((q) => q.kind === "soundcheck-ability"), "soundcheck"],
  sounditem: [sound.find((q) => q.kind === "soundcheck-item" && !q.id.includes("force_staff")), "soundcheck"],
};
export const journeyFixtures = Object.fromEntries(
  Object.entries(examples).map(([key, [question, game]]) => [
    key,
    Object.fromEntries(
      ["answering", "reveal", "laterClue"].map((phase) => [
        phase,
        publicQuestionForRound(
          question,
          {
            id: "fixture",
            game,
            phase: phase === "laterClue" ? "answering" : phase,
            answerDuration: 15000,
            answerDeadline: Date.now() + (phase === "laterClue" ? 5000 : 15000),
          },
          Date.now(),
        ),
      ]),
    ),
  ]),
);

export async function journeyBrowser(appUrl) {
  const browser = await openPlaywrightBrowser();
  async function setup(options = {}) {
    const mobile = Boolean(options.mobile);
    const width = options.width ?? (mobile ? 390 : 1400);
    const height = options.height ?? (mobile ? 844 : 1000);
    const { page } = await browser.newPage({
      viewport: { width, height },
      hasTouch: mobile,
      isMobile: mobile,
      isolated: Boolean(options.real),
      cookies: options.cookie ? [{ name: "queue_arcade_session", value: options.cookie, url: appUrl }] : [],
    });
    if (options.real) {
      await page.goto(appUrl + (options.path || "/"));
      await page.waitFor(`document.readyState==='complete' && !!document.querySelector('main')`, 20000);
      return page;
    }
    await page.addInitScript(`(() => {
      const fixtures = ${JSON.stringify(journeyFixtures)};
      const options = ${JSON.stringify(options)};
      const state = window.__journey = {kind:options.kind || 'classic', authenticated:options.connected || false, holdProfile:options.holdProfile||false, omitIdentity:options.omitIdentity||false, number:0, phase:'answering', votes:new Map(), submissions:[], reports:[], calls:[], roundFailures:0, voteFailures:0, blockRounds:false, waiting:true, isHost:true, name:'Journey player', messages:[], heldParty:options.holdParty || null,heldPartyBody:options.holdPartyBody || null};
      const roomId = 'dota2:journey-fixture:public';
      const idFor = number => roomId + ':round:' + number;
      const response = (value,status=200) => new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
      const party = () => ({waiting:state.waiting,countdownMs:0,privateRoom:{code:'JOURNEY',games:['trivia'],formats:[],startedAt:state.waiting?null:1000,isHost:state.isHost,players:[{name:state.name,host:state.isHost,self:true,away:false,score:0},{name:'Second player',host:!state.isHost,self:false,away:false,score:0}],messages:state.messages},presence:{activePlayers:2}});
      const identityFor = guest => state.authenticated ? {kind:'account',id:'journey-account'} : {kind:'guest',id:guest};
      const sameIdentity = (a,b) => a?.kind===b?.kind && a?.id===b?.id;
      const originalFetch = window.fetch.bind(window);
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === 'string' ? input : input.url,location.href);
        const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
        state.calls.push({path:url.pathname,method:init.method || 'GET',body});
        if (url.pathname === '/api/me') {const payload=state.authenticated ? {authenticated:true,profile:{user:{id:'journey-account',steamId:'76561198000000011',displayName:'Journey account',avatarUrl:null,profileUrl:'',createdAt:0},stats:{answered:0,correct:0,accuracy:0,currentStreak:0,bestStreak:0,bestTenCorrect:null,firstStageCorrect:0,progressiveCorrect:0,progressiveAnswered:0,formats:[],recentRounds:[]}}} : {authenticated:false}; if(state.holdProfile){state.holdProfile=false;await new Promise(resolve=>state.releaseProfile=resolve);} return response(payload);}
        if (url.pathname === '/api/rounds') {
          if(state.blockRounds) throw new TypeError('Failed to fetch');
          if(state.roundFailures-- > 0) return response({error:'Temporary failure'},503);
          const boot = state.number===0;
          const number = state.number;
          if(boot) state.number=1;
          const phase = boot?'reveal':state.phase;
          const now=Date.now(),id=idFor(number),question={...fixtures[state.kind][phase==='answering'&&state.laterClue?'laterClue':phase],id};
          const identity=identityFor(url.searchParams.get('playerId'));
          const stored=state.votes.get(id+'|'+identity.kind+':'+identity.id);
          const counts=[0,0,0,0];
          if(stored && stored.vote.answerIndex>=0) counts[stored.vote.answerIndex]=1;
          const previousResults=[...state.votes.entries()].filter(([,result])=>result.roundId!==id&&sameIdentity(result.identity,identity)).map(([,result])=>({roundId:result.roundId,correct:result.correct,points:result.correct?200:0,game:fixtures[result.kind].answering.game,category:fixtures[result.kind].answering.category}));
          const payload={playerIdentity:state.omitIdentity?null:identity,serverNow:now,room:{id:roomId,gameId:'dota2',contentVersion:'fixture',mode:'mixed',filter:'Mixed'},round:{id,number,game:question.game,phase,startedAt:now,answerDeadline:now+15000,revealDeadline:now+(boot?80:22000),answerDuration:15000},questionRevision:id+':'+state.kind+':'+phase+':'+question.clueStage,question,presence:{activePlayers:2},crowd:{counts:phase==='reveal'?counts:[0,0,0,0],total:stored?1:0,keyCounts:phase==='reveal'&&stored?.vote.answerKey?[{answerKey:stored.vote.answerKey,count:1}]:[],scoreSummary:phase==='reveal'?{correctCount:stored?.correct?1:0,average:stored?.correct?200:0,best:stored?.correct?200:0,playerPoints:stored?.correct?200:0}:null},playerVote:stored?.vote??null,playerReport:null,previousResults};
          if(state.holdRound) {state.holdRound=false; return new Promise(resolve=>state.releaseRound=()=>resolve(response(payload)));}
          return response(payload);
        }
        if(url.pathname === '/api/votes') {
          state.submissions.push(body);
          const identity=identityFor(body.voterId);
          if(state.voteFailures-- > 0) return response({error:'Temporary failure'},503);
          const answer=fixtures[state.kind].reveal.reveal;
          const correct=body.answerKey?body.answerKey===answer.correctAnswerKey:body.answerIndex===answer.correctIndex;
          const vote={answerIndex:body.answerIndex,...(body.answerKey?{answerKey:body.answerKey}:{}),submittedAt:Date.now()};
          state.votes.set(body.roundId+'|'+identity.kind+':'+identity.id,{roundId:body.roundId,vote,correct,kind:state.kind,identity});
          if(state.holdVote) {state.holdVote=false; await new Promise(resolve=>state.releaseVote=resolve);}
          if(state.failHeldVote){state.failHeldVote=false;throw new TypeError('Failed to fetch');}
          return response({playerIdentity:state.omitIdentity?null:identity,accepted:true,playerVote:vote,counts:[0,0,0,0],total:1,keyCounts:[],scoreSummary:null});
        }
        if(url.pathname === '/api/reports') {state.reports.push(body); return response({accepted:true,reason:body.reason});}
        if(url.pathname === '/api/private-rooms') {
          if(url.searchParams.has('peek')) return response({error:'Unknown private room'},404);
          if(body.action==='rename') state.name=body.name;
          const payload=party();
          if(state.heldPartyBody && ((!body.action&&state.heldPartyBody==='create') || body.action===state.heldPartyBody)) {state.heldPartyBody=null; return new Response(new ReadableStream({start(){}}),{headers:{'Content-Type':'application/json'}});}
          if(state.heldParty && ((!body.action&&state.heldParty==='create') || body.action===state.heldParty)) {state.heldParty=null; return new Promise(resolve=>state.releaseParty=()=>resolve(response(payload)));}
          return response(payload);
        }
        if(url.pathname === '/api/private-rooms/start') {state.waiting=false; return response(party());}
        if(url.pathname === '/api/private-rooms/messages') {state.messages.push({id:String(state.messages.length+1),name:state.name,text:body.text,at:Date.now()});return response(party());}
        if(url.pathname.startsWith('/api/')) return response({ok:true,activePlayers:2});
        return originalFetch(input,init);
      };
    })();`);
    await page.goto(appUrl + (options.path || "/play"));
    await page.waitFor(`document.querySelector('main')?.dataset.clientReady === 'true'`, 20000);
    if (!options.path) await page.waitFor(`document.querySelector('main')?.dataset.phase === 'answering'`, 20000);
    return page;
  }
  return { ...browser, setup };
}

export async function fillInput(tab, selector, value) {
  await tab.page.locator(selector).first().fill(value);
}

export async function nativeKey(tab, key, modifiers = 0) {
  const mods = [];
  if (modifiers & 1) mods.push("Alt");
  if (modifiers & 2) mods.push("Control");
  if (modifiers & 4) mods.push("Meta");
  if (modifiers & 8) mods.push("Shift");
  const normalized = key === " " ? "Space" : key;
  await tab.page.keyboard.press(mods.length ? `${mods.join("+")}+${normalized}` : normalized);
}

export async function tap(tab, selector, index = 0) {
  const locator = tab.page.locator(selector).nth(index);
  await locator.scrollIntoViewIfNeeded();
  await locator.tap();
}

export async function changeRound(tab, expression) {
  const before = await tab.evaluate("window.__journey.calls.filter((c) => c.path === '/api/rounds').length");
  await tab.evaluate(`${expression};window.dispatchEvent(new Event('focus'));`);
  const blocked = await tab.evaluate("Boolean(window.__journey.blockRounds || window.__journey.holdRound)");
  if (!blocked) {
    await tab.waitFor(`window.__journey.calls.filter((c) => c.path === '/api/rounds').length > ${before}`, 10_000);
  }
}

export async function touchRange(tab, selector, target) {
  const slider = tab.page.locator(selector).first();
  await slider.scrollIntoViewIfNeeded();
  await slider.fill(String(target));
  await tab.waitFor(`Number(document.querySelector(${JSON.stringify(selector)})?.value) === ${target}`, 5_000);
}
