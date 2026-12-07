#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, Address, Env, String, Vec,
};

/// Minimal SEP-50-aligned Soroban NFT collection contract used to demonstrate
/// real on-chain NFT ownership snapshots for ZK Dual Eligibility.
///
/// Core ownership methods (`name`, `symbol`, `balance`, `owner_of`, `transfer`,
/// `mint`) follow Stellar SEP-50 naming conventions, with `token_ids` and
/// `total_supply` added to make snapshot indexing deterministic and auditable.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum NftError {
    AdminNotSet = 1,
    TokenAlreadyMinted = 2,
    TokenNotFound = 3,
    NotTokenOwner = 4,
}

#[derive(Clone)]
#[contracttype]
enum DataKey {
    Admin,
    Name,
    Symbol,
    TotalSupply,
    TokenIds,
    Owner(u32),
    Balance(Address),
}

#[contract]
pub struct NftDemoContract;

#[contractimpl]
impl NftDemoContract {
    pub fn __constructor(env: Env, admin: Address, name: String, symbol: String) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Name, &name);
        env.storage().instance().set(&DataKey::Symbol, &symbol);
        env.storage().instance().set(&DataKey::TotalSupply, &0u32);
        let ids: Vec<u32> = Vec::new(&env);
        env.storage().instance().set(&DataKey::TokenIds, &ids);
    }

    pub fn admin(env: Env) -> Result<Address, NftError> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(NftError::AdminNotSet)
    }

    pub fn name(env: Env) -> String {
        env.storage()
            .instance()
            .get(&DataKey::Name)
            .unwrap_or_else(|| String::from_str(&env, ""))
    }

    pub fn symbol(env: Env) -> String {
        env.storage()
            .instance()
            .get(&DataKey::Symbol)
            .unwrap_or_else(|| String::from_str(&env, ""))
    }

    pub fn total_supply(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::TotalSupply)
            .unwrap_or(0)
    }

    pub fn token_ids(env: Env) -> Vec<u32> {
        env.storage()
            .instance()
            .get(&DataKey::TokenIds)
            .unwrap_or_else(|| Vec::new(&env))
    }

    pub fn balance(env: Env, owner: Address) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::Balance(owner))
            .unwrap_or(0)
    }

    pub fn owner_of(env: Env, token_id: u32) -> Result<Address, NftError> {
        env.storage()
            .persistent()
            .get(&DataKey::Owner(token_id))
            .ok_or(NftError::TokenNotFound)
    }

    pub fn mint(env: Env, to: Address, token_id: u32) -> Result<(), NftError> {
        Self::admin(env.clone())?.require_auth();

        if env.storage().persistent().has(&DataKey::Owner(token_id)) {
            return Err(NftError::TokenAlreadyMinted);
        }

        env.storage().persistent().set(&DataKey::Owner(token_id), &to);

        let bal = Self::balance(env.clone(), to.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Balance(to), &(bal + 1));

        let supply = Self::total_supply(env.clone());
        env.storage()
            .instance()
            .set(&DataKey::TotalSupply, &(supply + 1));

        let mut ids = Self::token_ids(env.clone());
        ids.push_back(token_id);
        env.storage().instance().set(&DataKey::TokenIds, &ids);

        Ok(())
    }

    pub fn transfer(env: Env, from: Address, to: Address, token_id: u32) -> Result<(), NftError> {
        from.require_auth();

        let current_owner = Self::owner_of(env.clone(), token_id)?;
        if current_owner != from {
            return Err(NftError::NotTokenOwner);
        }

        if from == to {
            return Ok(());
        }

        env.storage().persistent().set(&DataKey::Owner(token_id), &to);

        let from_bal = Self::balance(env.clone(), from.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Balance(from), &(from_bal.saturating_sub(1)));

        let to_bal = Self::balance(env.clone(), to.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Balance(to), &(to_bal + 1));

        Ok(())
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn mint_owner_balance_and_transfer() {
        let env = Env::default();
        let admin = Address::generate(&env);
        let alice = Address::generate(&env);
        let bob = Address::generate(&env);

        let contract_id = env.register(
            NftDemoContract {},
            (
                admin.clone(),
                String::from_str(&env, "Caatinga Founders Pass"),
                String::from_str(&env, "CFP"),
            ),
        );
        let client = NftDemoContractClient::new(&env, &contract_id);

        assert_eq!(client.name(), String::from_str(&env, "Caatinga Founders Pass"));
        assert_eq!(client.symbol(), String::from_str(&env, "CFP"));
        assert_eq!(client.total_supply(), 0);

        env.mock_all_auths();
        client.mint(&alice, &101);
        client.mint(&alice, &102);

        assert_eq!(client.total_supply(), 2);
        assert_eq!(client.balance(&alice), 2);
        assert_eq!(client.owner_of(&101), alice);
        assert_eq!(client.try_mint(&bob, &101), Err(Ok(NftError::TokenAlreadyMinted)));

        client.transfer(&alice, &bob, &101);
        assert_eq!(client.owner_of(&101), bob);
        assert_eq!(client.balance(&alice), 1);
        assert_eq!(client.balance(&bob), 1);
        assert_eq!(client.try_owner_of(&999), Err(Ok(NftError::TokenNotFound)));
    }
}

