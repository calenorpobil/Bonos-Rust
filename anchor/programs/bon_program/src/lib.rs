//! bon_program — Marketplace de bonos con escrow vía PDA y compra atómica.
//!
//! Concepto central (objetivo formativo): el listado de bonos se custodia en una
//! cuenta **escrow** que es una *Associated Token Account* propiedad de una **PDA**
//! (`BondListing`). Una PDA no tiene clave privada: solo este programa puede firmar
//! en su nombre (CPI con `seeds`), de modo que los bonos depositados únicamente se
//! mueven según las reglas del programa.
//!
//! La instrucción `purchase_bond` realiza, en una sola transacción, **dos**
//! transferencias SPL (stablecoin comprador→emisor y bono escrow→comprador). Si
//! cualquiera falla, Solana revierte toda la transacción → compra **atómica**.

use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{
    self, CloseAccount, Mint, Token, TokenAccount, TransferChecked,
};

declare_id!("ApaCC2fkZHYkwxSFwBUf6n2P1gQSqMcy5TfyoBvTRvt7");

/// Seed raíz de la PDA del listado.
pub const LISTING_SEED: &[u8] = b"listing";

#[program]
pub mod bon_program {
    use super::*;

    /// Crea un listado: deriva la PDA de escrow, registra emisor/precio/stablecoin
    /// y transfiere `quantity` bonos del emisor al escrow.
    pub fn initialize_bond_listing(
        ctx: Context<InitializeBondListing>,
        quantity: u64,
        price_per_bond: u64,
    ) -> Result<()> {
        require!(quantity > 0, BonError::InvalidQuantity);
        require!(price_per_bond > 0, BonError::InvalidPrice);

        let listing = &mut ctx.accounts.listing;
        listing.issuer = ctx.accounts.issuer.key();
        listing.bond_mint = ctx.accounts.bond_mint.key();
        listing.payment_mint = ctx.accounts.payment_mint.key();
        listing.price_per_bond = price_per_bond;
        listing.available = quantity;
        listing.bump = ctx.bumps.listing;
        listing.active = true;

        // Depositar los bonos del emisor en el escrow (el emisor firma).
        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.issuer_bond_ata.to_account_info(),
                    mint: ctx.accounts.bond_mint.to_account_info(),
                    to: ctx.accounts.escrow.to_account_info(),
                    authority: ctx.accounts.issuer.to_account_info(),
                },
            ),
            quantity,
            ctx.accounts.bond_mint.decimals,
        )?;

        emit!(ListingCreated {
            listing: listing.key(),
            issuer: listing.issuer,
            bond_mint: listing.bond_mint,
            payment_mint: listing.payment_mint,
            quantity,
            price_per_bond,
        });
        Ok(())
    }

    /// Listado incremental: añade un lote más de bonos a un listado existente.
    pub fn add_inventory(ctx: Context<AddInventory>, quantity: u64) -> Result<()> {
        require!(quantity > 0, BonError::InvalidQuantity);
        let listing = &mut ctx.accounts.listing;

        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.issuer_bond_ata.to_account_info(),
                    mint: ctx.accounts.bond_mint.to_account_info(),
                    to: ctx.accounts.escrow.to_account_info(),
                    authority: ctx.accounts.issuer.to_account_info(),
                },
            ),
            quantity,
            ctx.accounts.bond_mint.decimals,
        )?;

        listing.available = listing
            .available
            .checked_add(quantity)
            .ok_or(BonError::MathOverflow)?;
        listing.active = true;

        emit!(InventoryAdded {
            listing: listing.key(),
            quantity,
            available: listing.available,
        });
        Ok(())
    }

    /// Compra atómica: stablecoin comprador→emisor y bonos escrow→comprador.
    pub fn purchase_bond(ctx: Context<PurchaseBond>, quantity: u64) -> Result<()> {
        let listing = &ctx.accounts.listing;

        require!(listing.active, BonError::ListingInactive);
        require!(quantity > 0, BonError::InvalidQuantity);
        require!(quantity <= listing.available, BonError::InsufficientStock);

        // Precio total = precio_por_bono × cantidad (con control de overflow).
        let total_price = listing
            .price_per_bond
            .checked_mul(quantity)
            .ok_or(BonError::MathOverflow)?;

        // 1) Pago: stablecoin del comprador al emisor (el comprador firma).
        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.buyer_payment_ata.to_account_info(),
                    mint: ctx.accounts.payment_mint.to_account_info(),
                    to: ctx.accounts.issuer_payment_ata.to_account_info(),
                    authority: ctx.accounts.buyer.to_account_info(),
                },
            ),
            total_price,
            ctx.accounts.payment_mint.decimals,
        )?;

        // 2) Entrega: bonos del escrow al comprador (firma la PDA del listado).
        let issuer = listing.issuer;
        let bond_mint = listing.bond_mint;
        let signer_seeds: &[&[&[u8]]] = &[&[
            LISTING_SEED,
            issuer.as_ref(),
            bond_mint.as_ref(),
            &[listing.bump],
        ]];
        token::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.escrow.to_account_info(),
                    mint: ctx.accounts.bond_mint.to_account_info(),
                    to: ctx.accounts.buyer_bond_ata.to_account_info(),
                    authority: ctx.accounts.listing.to_account_info(),
                },
                signer_seeds,
            ),
            quantity,
            ctx.accounts.bond_mint.decimals,
        )?;

        // 3) Actualizar disponibilidad.
        let listing = &mut ctx.accounts.listing;
        listing.available = listing
            .available
            .checked_sub(quantity)
            .ok_or(BonError::MathOverflow)?;
        if listing.available == 0 {
            listing.active = false;
        }

        emit!(BondPurchased {
            listing: listing.key(),
            buyer: ctx.accounts.buyer.key(),
            quantity,
            total_price,
            remaining: listing.available,
        });
        Ok(())
    }

    /// Actualiza el precio por bono. Solo el emisor (constraint `has_one`).
    pub fn update_price(ctx: Context<UpdateListing>, new_price: u64) -> Result<()> {
        require!(new_price > 0, BonError::InvalidPrice);
        let listing = &mut ctx.accounts.listing;
        let old_price = listing.price_per_bond;
        listing.price_per_bond = new_price;

        emit!(PriceUpdated {
            listing: listing.key(),
            old_price,
            new_price,
        });
        Ok(())
    }

    /// Cancela el listado: devuelve los bonos restantes del escrow al emisor,
    /// cierra el escrow y la cuenta de listado (rent → emisor). Solo el emisor.
    pub fn cancel_listing(ctx: Context<CancelListing>) -> Result<()> {
        let listing = &ctx.accounts.listing;
        let remaining = ctx.accounts.escrow.amount;

        let issuer = listing.issuer;
        let bond_mint = listing.bond_mint;
        let signer_seeds: &[&[&[u8]]] = &[&[
            LISTING_SEED,
            issuer.as_ref(),
            bond_mint.as_ref(),
            &[listing.bump],
        ]];

        // Devolver los bonos restantes al emisor (si hay).
        if remaining > 0 {
            token::transfer_checked(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    TransferChecked {
                        from: ctx.accounts.escrow.to_account_info(),
                        mint: ctx.accounts.bond_mint.to_account_info(),
                        to: ctx.accounts.issuer_bond_ata.to_account_info(),
                        authority: ctx.accounts.listing.to_account_info(),
                    },
                    signer_seeds,
                ),
                remaining,
                ctx.accounts.bond_mint.decimals,
            )?;
        }

        // Cerrar la ATA de escrow (rent → emisor). Firma la PDA.
        token::close_account(CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            CloseAccount {
                account: ctx.accounts.escrow.to_account_info(),
                destination: ctx.accounts.issuer.to_account_info(),
                authority: ctx.accounts.listing.to_account_info(),
            },
            signer_seeds,
        ))?;

        emit!(ListingCancelled {
            listing: ctx.accounts.listing.key(),
            returned: remaining,
        });
        // La cuenta `listing` se cierra por el atributo `close = issuer`.
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

/// Estado on-chain de un listado de bonos en venta.
#[account]
#[derive(InitSpace)]
pub struct BondListing {
    /// Emisor/propietario que listó los bonos (única autoridad de gestión).
    pub issuer: Pubkey,
    /// Mint del bono en venta.
    pub bond_mint: Pubkey,
    /// Mint de la stablecoin aceptada como pago.
    pub payment_mint: Pubkey,
    /// Precio por bono, en unidades base de la stablecoin.
    pub price_per_bond: u64,
    /// Bonos disponibles actualmente en el escrow.
    pub available: u64,
    /// Bump de la PDA del listado (para firmar CPIs).
    pub bump: u8,
    /// `true` mientras el listado acepte compras.
    pub active: bool,
}

// ---------------------------------------------------------------------------
// Contextos de instrucciones
// ---------------------------------------------------------------------------

#[derive(Accounts)]
pub struct InitializeBondListing<'info> {
    #[account(mut)]
    pub issuer: Signer<'info>,

    pub bond_mint: Account<'info, Mint>,
    pub payment_mint: Account<'info, Mint>,

    /// ATA del emisor de la que salen los bonos al escrow.
    #[account(
        mut,
        associated_token::mint = bond_mint,
        associated_token::authority = issuer,
    )]
    pub issuer_bond_ata: Account<'info, TokenAccount>,

    /// PDA de estado del listado.
    #[account(
        init,
        payer = issuer,
        space = 8 + BondListing::INIT_SPACE,
        seeds = [LISTING_SEED, issuer.key().as_ref(), bond_mint.key().as_ref()],
        bump,
    )]
    pub listing: Account<'info, BondListing>,

    /// ATA de escrow propiedad de la PDA `listing`.
    #[account(
        init,
        payer = issuer,
        associated_token::mint = bond_mint,
        associated_token::authority = listing,
    )]
    pub escrow: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AddInventory<'info> {
    #[account(mut)]
    pub issuer: Signer<'info>,

    pub bond_mint: Account<'info, Mint>,

    #[account(
        mut,
        has_one = issuer @ BonError::Unauthorized,
        has_one = bond_mint @ BonError::InvalidBondMint,
        seeds = [LISTING_SEED, issuer.key().as_ref(), bond_mint.key().as_ref()],
        bump = listing.bump,
    )]
    pub listing: Account<'info, BondListing>,

    #[account(
        mut,
        associated_token::mint = bond_mint,
        associated_token::authority = issuer,
    )]
    pub issuer_bond_ata: Account<'info, TokenAccount>,

    #[account(
        mut,
        associated_token::mint = bond_mint,
        associated_token::authority = listing,
    )]
    pub escrow: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct PurchaseBond<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,

    /// CHECK: validado contra `listing.issuer`; solo recibe el pago.
    #[account(mut, address = listing.issuer @ BonError::Unauthorized)]
    pub issuer: UncheckedAccount<'info>,

    pub bond_mint: Box<Account<'info, Mint>>,
    pub payment_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        has_one = bond_mint @ BonError::InvalidBondMint,
        has_one = payment_mint @ BonError::InvalidPaymentMint,
        seeds = [LISTING_SEED, listing.issuer.as_ref(), bond_mint.key().as_ref()],
        bump = listing.bump,
    )]
    pub listing: Box<Account<'info, BondListing>>,

    #[account(
        mut,
        associated_token::mint = bond_mint,
        associated_token::authority = listing,
    )]
    pub escrow: Box<Account<'info, TokenAccount>>,

    /// ATA de bonos del comprador (se crea si no existe).
    #[account(
        init_if_needed,
        payer = buyer,
        associated_token::mint = bond_mint,
        associated_token::authority = buyer,
    )]
    pub buyer_bond_ata: Box<Account<'info, TokenAccount>>,

    /// ATA de stablecoin del comprador (origen del pago).
    #[account(
        mut,
        associated_token::mint = payment_mint,
        associated_token::authority = buyer,
    )]
    pub buyer_payment_ata: Box<Account<'info, TokenAccount>>,

    /// ATA de stablecoin del emisor (destino del pago; se crea si no existe).
    #[account(
        init_if_needed,
        payer = buyer,
        associated_token::mint = payment_mint,
        associated_token::authority = issuer,
    )]
    pub issuer_payment_ata: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateListing<'info> {
    pub issuer: Signer<'info>,

    #[account(
        mut,
        has_one = issuer @ BonError::Unauthorized,
        seeds = [LISTING_SEED, issuer.key().as_ref(), listing.bond_mint.as_ref()],
        bump = listing.bump,
    )]
    pub listing: Account<'info, BondListing>,
}

#[derive(Accounts)]
pub struct CancelListing<'info> {
    #[account(mut)]
    pub issuer: Signer<'info>,

    pub bond_mint: Account<'info, Mint>,

    #[account(
        mut,
        close = issuer,
        has_one = issuer @ BonError::Unauthorized,
        has_one = bond_mint @ BonError::InvalidBondMint,
        seeds = [LISTING_SEED, issuer.key().as_ref(), bond_mint.key().as_ref()],
        bump = listing.bump,
    )]
    pub listing: Account<'info, BondListing>,

    #[account(
        mut,
        associated_token::mint = bond_mint,
        associated_token::authority = listing,
    )]
    pub escrow: Account<'info, TokenAccount>,

    #[account(
        mut,
        associated_token::mint = bond_mint,
        associated_token::authority = issuer,
    )]
    pub issuer_bond_ata: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

// ---------------------------------------------------------------------------
// Eventos
// ---------------------------------------------------------------------------

#[event]
pub struct ListingCreated {
    pub listing: Pubkey,
    pub issuer: Pubkey,
    pub bond_mint: Pubkey,
    pub payment_mint: Pubkey,
    pub quantity: u64,
    pub price_per_bond: u64,
}

#[event]
pub struct InventoryAdded {
    pub listing: Pubkey,
    pub quantity: u64,
    pub available: u64,
}

#[event]
pub struct BondPurchased {
    pub listing: Pubkey,
    pub buyer: Pubkey,
    pub quantity: u64,
    pub total_price: u64,
    pub remaining: u64,
}

#[event]
pub struct PriceUpdated {
    pub listing: Pubkey,
    pub old_price: u64,
    pub new_price: u64,
}

#[event]
pub struct ListingCancelled {
    pub listing: Pubkey,
    pub returned: u64,
}

// ---------------------------------------------------------------------------
// Errores
// ---------------------------------------------------------------------------

#[error_code]
pub enum BonError {
    #[msg("El listado no está activo o no tiene bonos depositados")]
    ListingInactive,
    #[msg("Stock insuficiente: la cantidad solicitada supera la disponible")]
    InsufficientStock,
    #[msg("Operación no autorizada: solo el emisor puede gestionar el listado")]
    Unauthorized,
    #[msg("Desbordamiento aritmético")]
    MathOverflow,
    #[msg("La cantidad debe ser mayor que cero")]
    InvalidQuantity,
    #[msg("El precio debe ser mayor que cero")]
    InvalidPrice,
    #[msg("El mint del bono no coincide con el del listado")]
    InvalidBondMint,
    #[msg("El mint de pago no coincide con el del listado")]
    InvalidPaymentMint,
}
