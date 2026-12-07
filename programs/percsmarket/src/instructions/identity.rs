//! World ID → HumanPass (BACKEND.md §4.1).
//!
//! The transaction is `[Ed25519Program verify, register_human]`. We read the
//! instructions sysvar and require that the previous instruction verified one
//! signature by `config.verifier_pubkey` over the exact UTF-8 bytes
//! `"{wallet}:0x{nullifier_hex}:{valid_until}"` (services/verifier signs these).

use anchor_lang::prelude::*;
use anchor_lang::solana_program::ed25519_program;
use anchor_lang::solana_program::sysvar::instructions::{load_current_index_checked, load_instruction_at_checked};

use crate::errors::PercsmarketError;
use crate::events;
use crate::state::*;

pub fn attestation_message(wallet: &Pubkey, nullifier_hash: &[u8; 32], valid_until: i64) -> String {
    let mut hex = String::with_capacity(64);
    for b in nullifier_hash {
        hex.push_str(&format!("{b:02x}"));
    }
    format!("{wallet}:0x{hex}:{valid_until}")
}

/// Parse an Ed25519Program instruction holding exactly one inline signature.
/// Returns (pubkey, message). Offsets must point inside this same instruction.
fn parse_ed25519(data: &[u8]) -> Result<([u8; 32], Vec<u8>)> {
    let bad = || error!(PercsmarketError::InvalidAttestation);
    require!(data.len() >= 16 && data[0] == 1, PercsmarketError::InvalidAttestation);
    let u16_at = |i: usize| -> Result<u16> { Ok(u16::from_le_bytes([*data.get(i).ok_or_else(bad)?, *data.get(i + 1).ok_or_else(bad)?])) };
    let sig_ix = u16_at(4)?;
    let pk_off = u16_at(6)? as usize;
    let pk_ix = u16_at(8)?;
    let msg_off = u16_at(10)? as usize;
    let msg_len = u16_at(12)? as usize;
    let msg_ix = u16_at(14)?;
    // u16::MAX means "this instruction"
    require!(sig_ix == u16::MAX && pk_ix == u16::MAX && msg_ix == u16::MAX, PercsmarketError::InvalidAttestation);
    let pk: [u8; 32] = data.get(pk_off..pk_off + 32).ok_or_else(bad)?.try_into().map_err(|_| bad())?;
    let msg = data.get(msg_off..msg_off + msg_len).ok_or_else(bad)?.to_vec();
    Ok((pk, msg))
}

pub fn register_human(ctx: Context<RegisterHuman>, nullifier_hash: [u8; 32], valid_until: i64) -> Result<()> {
    let now = crate::utils::now()?;
    require!(valid_until >= now, PercsmarketError::AttestationExpired);

    let ixs = &ctx.accounts.instructions;
    let current = load_current_index_checked(ixs)?;
    require!(current > 0, PercsmarketError::InvalidAttestation);
    let ed = load_instruction_at_checked((current - 1) as usize, ixs)?;
    require_keys_eq!(ed.program_id, ed25519_program::ID, PercsmarketError::InvalidAttestation);
    let (pk, msg) = parse_ed25519(&ed.data)?;
    require!(pk == ctx.accounts.config.verifier_pubkey.to_bytes(), PercsmarketError::InvalidAttestation);
    let expected = attestation_message(&ctx.accounts.wallet.key(), &nullifier_hash, valid_until);
    require!(msg == expected.as_bytes(), PercsmarketError::InvalidAttestation);

    // `init` on ["human", nullifier] is what makes one pass per human.
    let pass = &mut ctx.accounts.human_pass;
    pass.wallet = ctx.accounts.wallet.key();
    pass.nullifier_hash = nullifier_hash;
    pass.created_at = now;
    pass.open_markets_count = 0;
    pass.bump = ctx.bumps.human_pass;
    emit!(events::HumanRegistered { wallet: pass.wallet, human_pass: pass.key() });
    Ok(())
}

#[derive(Accounts)]
#[instruction(nullifier_hash: [u8; 32])]
pub struct RegisterHuman<'info> {
    #[account(mut)]
    pub wallet: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(init, payer = wallet, space = HumanPass::SPACE, seeds = [HumanPass::SEED, nullifier_hash.as_ref()], bump)]
    pub human_pass: Box<Account<'info, HumanPass>>,
    /// CHECK: address-constrained to the instructions sysvar.
    #[account(address = anchor_lang::solana_program::sysvar::instructions::ID)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn message_matches_verifier_format() {
        let w = Pubkey::new_from_array([7; 32]);
        let mut n = [0u8; 32];
        n[31] = 0xab;
        let m = attestation_message(&w, &n, 1_700_000_000);
        assert!(m.starts_with(&w.to_string()));
        assert!(m.ends_with(":0x00000000000000000000000000000000000000000000000000000000000000ab:1700000000"));
    }
}
