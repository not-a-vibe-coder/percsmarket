import { BorshCoder, EventParser, type Idl } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import type { IndexedEvent } from "@percsmarket/sdk";
import { config } from "./config";

const idlFile=new URL("../../../target/idl/percsmarket.json",import.meta.url);
let parserPromise:Promise<EventParser>|undefined;
async function eventParser(){
  parserPromise ??= Bun.file(idlFile).json().then(idl=>new EventParser(new PublicKey(config.programId),new BorshCoder(idl as Idl)));
  return parserPromise;
}

function jsonValue(value:any):any{
  if(value===null||value===undefined)return value;
  if(typeof value==="string"||typeof value==="number"||typeof value==="boolean")return value;
  if(typeof value.toBase58==="function")return value.toBase58();
  if(typeof value.toString==="function" && (value.constructor?.name==="BN" || value.constructor?.name==="PublicKey"))return value.toString();
  if(Array.isArray(value))return value.map(jsonValue);
  if(typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,jsonValue(v)]));
  return String(value);
}

type HeliusTransaction={signature?:string;slot?:number;blockTime?:number|null;timestamp?:number;logs?:string[];meta?:{logMessages?:string[]};transaction?:{signatures?:string[]}};

/** Decode Anchor `Program data:` events from Helius raw transaction logs with the generated IDL. */
export async function decodeHeliusTransaction(tx:HeliusTransaction):Promise<IndexedEvent[]>{
  const logs=tx.meta?.logMessages ?? tx.logs;
  const signature=tx.signature ?? tx.transaction?.signatures?.[0];
  if(!logs || !signature || tx.slot===undefined) return [];
  const ep=await eventParser();
  const decoded=[...ep.parseLogs(logs)];
  const blockTime=tx.blockTime ?? tx.timestamp ?? null;
  return decoded.map((event,eventIndex)=>({signature,slot:tx.slot!,blockTime,eventIndex,name:event.name[0].toUpperCase()+event.name.slice(1),data:jsonValue(event.data)}));
}
