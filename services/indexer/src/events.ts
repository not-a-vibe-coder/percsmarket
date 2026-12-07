import type { IndexedEvent } from "@percsmarket/sdk";
import { db } from "./db";

const str = (v: unknown) => String(v ?? "");
// Seconds; must match Config.risk on chain (BACKEND.md §9 defaults).
const PROPOSE_WINDOW = Number(Bun.env.PROPOSE_WINDOW_SECONDS ?? 86_400);
const DISPUTE_WINDOW = Number(Bun.env.DISPUTE_WINDOW_SECONDS ?? 86_400);
const num = (v: unknown) => Number(v ?? 0);

/** Persist normalized Anchor events and their read-model projections atomically. */
export async function ingestEvent(event: IndexedEvent, programId: string) {
  const client = await db.connect();
  try {
    await client.query("begin");
    const inserted = await client.query(
      `insert into indexed_events(signature,event_index,slot,block_time,event_name,program_id,payload)
       values($1,$2,$3,$4,$5,$6,$7) on conflict(signature,event_index) do nothing returning signature`,
      [event.signature, event.eventIndex, event.slot, event.blockTime ? new Date(event.blockTime * 1000) : null, event.name, programId, event.data],
    );
    if (!inserted.rowCount) { await client.query("commit"); return false; }

    const d = event.data;
    if (event.name === "MarketCreated") {
      await client.query(
        `insert into markets(address,creator,question_uri,kind,expiry,status,yes_mint,no_mint,correlation_tag,created_slot)
         values($1,$2,$3,$4,$5,'trading',$6,$7,$8,$9) on conflict(address) do nothing`,
        [str(d.market),str(d.creator),str(d.questionUri),str(d.kind).toLowerCase(),num(d.expiry),str(d.yesMint),str(d.noMint),d.correlationTag ?? null,event.slot],
      );
      await client.query(`insert into keeper_jobs(kind,target,due_at) values('update_twap',$1,now()) on conflict(kind,target) where status='queued' do nothing`,[str(d.market)]);
      if (str(d.kind).toLowerCase() === "feed") await client.query(`insert into keeper_jobs(kind,target,due_at) values('resolve_feed_market',$1,to_timestamp($2)) on conflict(kind,target) where status='queued' do nothing`,[str(d.market),num(d.expiry)]);
      // creator never proposes → finalize resolves Invalid once the propose window closes
      else await client.query(`insert into keeper_jobs(kind,target,due_at) values('finalize_market',$1,to_timestamp($2)) on conflict(kind,target) where status='queued' do nothing`,[str(d.market),num(d.expiry)+PROPOSE_WINDOW+60]);
    } else if (event.name === "Trade") {
      await client.query(`insert into trades(signature,event_index,market,trader,side,direction,amount,price,slot,block_time)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing`,
      [event.signature,event.eventIndex,str(d.market),str(d.trader),str(d.side).toLowerCase(),str(d.direction).toLowerCase(),str(d.amount),str(d.price),event.slot,event.blockTime ? new Date(event.blockTime*1000) : null]);
      await client.query(`update markets set mark_price=$2,updated_at=now() where address=$1`,[str(d.market),str(d.markPrice ?? d.price)]);
      if (event.blockTime) await client.query(`insert into price_points(market,slot,block_time,spot_price,mark_price,volume) values($1,$2,$3,$4,$5,$6) on conflict do nothing`,[str(d.market),event.slot,new Date(event.blockTime*1000),str(d.price),str(d.markPrice ?? d.price),str(d.amount)]);
      await client.query(`insert into keeper_jobs(kind,target,due_at) values('update_twap',$1,now()) on conflict(kind,target) where status='queued' do nothing`,[str(d.market)]);
    } else if (event.name === "TwapUpdated") {
      await client.query(`update markets set mark_price=$2,updated_at=now() where address=$1`,[str(d.market),str(d.markPrice)]);
      if (event.blockTime) await client.query(`insert into price_points(market,slot,block_time,spot_price,mark_price,volume) values($1,$2,$3,$4,$5,0) on conflict do nothing`,[str(d.market),event.slot,new Date(event.blockTime*1000),str(d.spotPrice),str(d.markPrice)]);
    } else if (event.name === "OutcomeProposed") {
      await client.query(`update markets set status='proposed',outcome=$2,updated_at=now() where address=$1`,[str(d.market),str(d.outcome).toLowerCase()]);
      await client.query(`delete from keeper_jobs where kind='finalize_market' and target=$1 and status='queued'`,[str(d.market)]);
      await client.query(`insert into keeper_jobs(kind,target,due_at) values('finalize_market',$1,now()+make_interval(secs=>$2)) on conflict(kind,target) where status='queued' do nothing`,[str(d.market),DISPUTE_WINDOW+60]);
    } else if (event.name === "OutcomeDisputed") {
      await client.query(`update markets set status='disputed',updated_at=now() where address=$1`,[str(d.market)]);
      await client.query(`delete from keeper_jobs where kind='finalize_market' and target=$1 and status='queued'`,[str(d.market)]);
    } else if (event.name === "MarketResolved") {
      const outcome = str(d.outcome).toLowerCase();
      await client.query(`update markets set status='resolved',outcome=$2,updated_at=now() where address=$1`,[str(d.market),outcome]);
      await client.query(`insert into resolutions(market,outcome,resolved_slot,block_time) values($1,$2,$3,$4) on conflict(market) do update set outcome=excluded.outcome,resolved_slot=excluded.resolved_slot,block_time=excluded.block_time`,[str(d.market),outcome,event.slot,event.blockTime ? new Date(event.blockTime*1000) : null]);
      await client.query(`insert into keeper_jobs(kind,target) values('settle_positions',$1),('settle_parlay_legs',$1) on conflict(kind,target) where status='queued' do nothing`,[str(d.market)]);
    } else if (event.name === "MarginAccountOpened") {
      await client.query(`insert into margin_accounts(address,owner,updated_slot) values($1,$2,$3) on conflict(address) do nothing`,[str(d.margin),str(d.owner),event.slot]);
    } else if (event.name === "MarginDeposit" || event.name === "MarginWithdrawal") {
      const delta=event.name === "MarginDeposit" ? num(d.amount) : -num(d.amount);
      await client.query(`insert into margin_accounts(address,owner,usdc_balance,updated_slot) values($1,$2,greatest(0,$3::numeric),$4) on conflict(address) do update set usdc_balance=greatest(0,margin_accounts.usdc_balance+$3::numeric),updated_slot=excluded.updated_slot`,[str(d.margin),str(d.owner),delta,event.slot]);
    } else if (event.name === "PositionOpened") {
      await client.query(`insert into positions(address,margin_account,owner,market,side,shares,entry_price,opened_at,updated_slot) values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict(address) do update set shares=excluded.shares,entry_price=excluded.entry_price,status='open',updated_slot=excluded.updated_slot`,[str(d.position),str(d.margin),str(d.owner),str(d.market),str(d.side).toLowerCase(),str(d.shares),str(d.entryPrice),num(d.openedAt),event.slot]);
    } else if (event.name === "PositionClosed") {
      await client.query(`update positions set status='closed',updated_slot=$2 where address=$1`,[str(d.position),event.slot]);
    } else if (event.name === "ParlayPlaced") {
      await client.query(`insert into parlays(address,owner,stake,potential_payout,status,updated_slot) values($1,$2,$3,$4,'open',$5) on conflict(address) do nothing`,[str(d.ticket),str(d.owner),str(d.stake),str(d.potentialPayout),event.slot]);
      const legs=Array.isArray(d.legs)?d.legs:[];
      for(let i=0;i<legs.length;i++){
        const leg=legs[i] as Record<string,unknown>;
        await client.query(`insert into parlay_legs(ticket,leg_index,market,side,entry_price,state) values($1,$2,$3,$4,$5,$6) on conflict(ticket,leg_index) do nothing`,[str(d.ticket),i,str(leg.market),str(leg.side).toLowerCase(),str(leg.entryPrice),str(leg.state).toLowerCase()]);
      }
    } else if (event.name === "ParlayLegSettled") {
      await client.query(`update parlay_legs set state=$3 where ticket=$1 and leg_index=$2`,[str(d.ticket),num(d.legIndex),str(d.state).toLowerCase()]);
    } else if (event.name === "ParlayCashedOut" || event.name === "ParlayClaimed") {
      await client.query(`update parlays set status=$2,updated_slot=$3 where address=$1`,[str(d.ticket),event.name === "ParlayCashedOut" ? "cashed_out" : "claimed",event.slot]);
    } else if (event.name === "Pledged") {
      const kind=str(d.pledgeKind).toLowerCase();
      await client.query(`insert into pledges(address,margin_account,pledge_kind,asset,amount,updated_slot) values($1,$2,$3,$4,$5,$6) on conflict(address) do update set amount=excluded.amount,updated_slot=excluded.updated_slot`,[`${str(d.margin)}:${str(d.asset)}`,str(d.margin),kind,str(d.asset),str(d.amount),event.slot]);
    } else if (event.name === "Unpledged") {
      await client.query(`delete from pledges where margin_account=$1 and asset=$2`,[str(d.margin),str(d.asset)]);
    } else if (event.name === "VaultDeposit" || event.name === "VaultWithdraw") {
      await client.query(`insert into vault_flows(signature,event_index,owner,kind,amount,slot,block_time) values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing`,[event.signature,event.eventIndex,str(d.owner),event.name === "VaultDeposit" ? "deposit" : "withdraw",str(d.amount),event.slot,event.blockTime ? new Date(event.blockTime*1000) : null]);
    }
    await client.query("commit");
    return true;
  } catch (e) { await client.query("rollback"); throw e; }
  finally { client.release(); }
}
