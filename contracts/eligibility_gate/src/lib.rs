#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    crypto::bls12_381::{
        Bls12381Fr as Fr, Bls12381G1Affine as G1Affine, Bls12381G2Affine as G2Affine,
    },
    vec, Address, BytesN, Env, Vec, U256,
};

/// Groth16 proof shape matching `contracts/verifier::Proof` wire-for-wire.
#[derive(Clone)]
#[contracttype]
pub struct Proof {
    pub a: G1Affine,
    pub b: G2Affine,
    pub c: G1Affine,
}

#[contractclient(name = "VerifierClient")]
pub trait VerifierInterface {
    fn verify_proof_embedded(env: Env, proof: Proof, pub_signals: Vec<Fr>) -> bool;
}

/// Distinct errors separating policy/authorization failures, replay protection,
/// and cryptographic ZK verification failures.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum GateError {
    AdminNotSet = 1,
    VerifierNotSet = 2,
    SnapshotNotFound = 3,
    SnapshotRevoked = 4,
    SnapshotAlreadyExists = 5,
    UnauthorizedContext = 6,
    NullifierAlreadyUsed = 7,
    InvalidProof = 8,
}

/// Admin-authenticated snapshot binding both Merkle roots, the collection ID,
/// and the exact Stellar ledger sequence observed when the snapshot was built.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct SnapshotRecord {
    pub snapshot_id: u32,
    pub allowlist_root: U256,
    pub nft_root: U256,
    pub collection_id: U256,
    pub snapshot_ledger: u64,
    pub active: bool,
}

#[derive(Clone)]
#[contracttype]
enum DataKey {
    Admin,
    Verifier,
    NftContract,
    Snapshot(u32),
    LatestSnapshotId,
    ContextEnabled(U256),
    UsedNullifier(U256, U256), // (action_context, nullifier)
    ClaimCount(U256),          // action_context -> count
}

/// Emitted ONLY after cryptographic verification and policy checks succeed.
/// Contains zero private witness fields (no wallet address, no identity
/// commitment, no token ID).
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EligibilityClaimed {
    #[topic]
    pub snapshot_id: u32,
    #[topic]
    pub action_context: U256,
    pub nullifier: U256,
}

#[contract]
pub struct EligibilityGate;

#[contractimpl]
impl EligibilityGate {
    /// Initializes the policy gate with an admin, a trusted Groth16 verifier
    /// contract (which embeds the frozen circuit VK), and the target NFT
    /// collection contract address.
    pub fn __constructor(env: Env, admin: Address, verifier: Address, nft_contract: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Verifier, &verifier);
        env.storage()
            .instance()
            .set(&DataKey::NftContract, &nft_contract);
        env.storage().instance().set(&DataKey::LatestSnapshotId, &0u32);
    }

    pub fn admin(env: Env) -> Result<Address, GateError> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(GateError::AdminNotSet)
    }

    pub fn verifier(env: Env) -> Result<Address, GateError> {
        env.storage()
            .instance()
            .get(&DataKey::Verifier)
            .ok_or(GateError::VerifierNotSet)
    }

    pub fn nft_contract(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::NftContract)
    }

    pub fn latest_snapshot_id(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::LatestSnapshotId)
            .unwrap_or(0)
    }

    /// Admin-gated in-place upgrade, matching Caatinga's `ctg upgrade` pattern.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), GateError> {
        Self::admin(env.clone())?.require_auth();
        env.deployer().update_current_contract_wasm(new_wasm_hash);
        Ok(())
    }

    /// Publishes a new authenticated eligibility snapshot.
    /// Clients CANNOT supply arbitrary Merkle roots or collection IDs when
    /// proving; they must reference a snapshot published here by the admin.
    pub fn publish_snapshot(
        env: Env,
        snapshot_id: u32,
        allowlist_root: U256,
        nft_root: U256,
        collection_id: U256,
        snapshot_ledger: u64,
    ) -> Result<SnapshotRecord, GateError> {
        Self::admin(env.clone())?.require_auth();

        let key = DataKey::Snapshot(snapshot_id);
        if env.storage().persistent().has(&key) {
            return Err(GateError::SnapshotAlreadyExists);
        }

        let record = SnapshotRecord {
            snapshot_id,
            allowlist_root,
            nft_root,
            collection_id,
            snapshot_ledger,
            active: true,
        };
        env.storage().persistent().set(&key, &record);

        let latest = Self::latest_snapshot_id(env.clone());
        if snapshot_id > latest {
            env.storage()
                .instance()
                .set(&DataKey::LatestSnapshotId, &snapshot_id);
        }

        Ok(record)
    }

    /// Revokes an existing snapshot (e.g., when a newer snapshot supersedes it
    /// after NFT transfers).
    pub fn revoke_snapshot(env: Env, snapshot_id: u32) -> Result<SnapshotRecord, GateError> {
        Self::admin(env.clone())?.require_auth();

        let key = DataKey::Snapshot(snapshot_id);
        let mut record: SnapshotRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(GateError::SnapshotNotFound)?;
        record.active = false;
        env.storage().persistent().set(&key, &record);
        Ok(record)
    }

    pub fn get_snapshot(env: Env, snapshot_id: u32) -> Result<SnapshotRecord, GateError> {
        env.storage()
            .persistent()
            .get(&DataKey::Snapshot(snapshot_id))
            .ok_or(GateError::SnapshotNotFound)
    }

    /// Enables or disables an action context (e.g. a specific private claim
    /// campaign or governance vote).
    pub fn set_context_enabled(
        env: Env,
        action_context: U256,
        enabled: bool,
    ) -> Result<(), GateError> {
        Self::admin(env.clone())?.require_auth();
        env.storage()
            .persistent()
            .set(&DataKey::ContextEnabled(action_context), &enabled);
        Ok(())
    }

    pub fn is_context_enabled(env: Env, action_context: U256) -> bool {
        env.storage()
            .persistent()
            .get(&DataKey::ContextEnabled(action_context))
            .unwrap_or(false)
    }

    pub fn is_nullifier_used(env: Env, action_context: U256, nullifier: U256) -> bool {
        env.storage()
            .persistent()
            .get(&DataKey::UsedNullifier(action_context, nullifier))
            .unwrap_or(false)
    }

    pub fn claim_count(env: Env, action_context: U256) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::ClaimCount(action_context))
            .unwrap_or(0)
    }

    /// Read-only verification against authenticated on-chain snapshot state and
    /// embedded VK, without recording the nullifier. Useful for simulation.
    pub fn verify_eligibility(
        env: Env,
        snapshot_id: u32,
        action_context: U256,
        nullifier: U256,
        proof: Proof,
    ) -> Result<bool, GateError> {
        let snapshot = Self::load_active_snapshot(&env, snapshot_id)?;
        Self::ensure_context_enabled(&env, &action_context)?;
        Self::check_proof_on_verifier(&env, &snapshot, &action_context, &nullifier, proof)
    }

    /// Verifies a dual-eligibility ZK proof against authenticated on-chain
    /// snapshot roots, collection ID, snapshot ledger, and action context,
    /// then consumes the nullifier to prevent replay.
    ///
    /// State is mutated ONLY AFTER all policy and cryptographic checks pass.
    pub fn verify_and_claim(
        env: Env,
        snapshot_id: u32,
        action_context: U256,
        nullifier: U256,
        proof: Proof,
    ) -> Result<bool, GateError> {
        // 1. Load authenticated snapshot (rejects missing or revoked snapshots).
        let snapshot = Self::load_active_snapshot(&env, snapshot_id)?;

        // 2. Enforce authorized action context.
        Self::ensure_context_enabled(&env, &action_context)?;

        // 3. Enforce replay protection BEFORE verification (distinct error from InvalidProof).
        if Self::is_nullifier_used(env.clone(), action_context.clone(), nullifier.clone()) {
            return Err(GateError::NullifierAlreadyUsed);
        }

        // 4. Construct public signals STRICTLY from authenticated contract state
        //    + claimed nullifier, and call the trusted verifier's embedded VK path.
        //    Public signal order matches `circuits/main.circom`:
        //      [0] nullifier
        //      [1] allowlistRoot
        //      [2] nftRoot
        //      [3] collectionId
        //      [4] snapshotLedger
        //      [5] actionContext
        let ok = Self::check_proof_on_verifier(
            &env,
            &snapshot,
            &action_context,
            &nullifier,
            proof,
        )?;
        if !ok {
            return Err(GateError::InvalidProof);
        }

        // 5. Commit state ONLY after cryptographic verification succeeded.
        env.storage()
            .persistent()
            .set(&DataKey::UsedNullifier(action_context.clone(), nullifier.clone()), &true);

        let count = Self::claim_count(env.clone(), action_context.clone());
        env.storage()
            .persistent()
            .set(&DataKey::ClaimCount(action_context.clone()), &(count + 1));

        EligibilityClaimed {
            snapshot_id,
            action_context,
            nullifier,
        }
        .publish(&env);

        Ok(true)
    }

    fn load_active_snapshot(env: &Env, snapshot_id: u32) -> Result<SnapshotRecord, GateError> {
        let record = Self::get_snapshot(env.clone(), snapshot_id)?;
        if !record.active {
            return Err(GateError::SnapshotRevoked);
        }
        Ok(record)
    }

    fn ensure_context_enabled(env: &Env, action_context: &U256) -> Result<(), GateError> {
        if !Self::is_context_enabled(env.clone(), action_context.clone()) {
            return Err(GateError::UnauthorizedContext);
        }
        Ok(())
    }

    fn check_proof_on_verifier(
        env: &Env,
        snapshot: &SnapshotRecord,
        action_context: &U256,
        nullifier: &U256,
        proof: Proof,
    ) -> Result<bool, GateError> {
        let verifier_addr = Self::verifier(env.clone())?;
        let pub_signals: Vec<Fr> = vec![
            env,
            Fr::from_u256(nullifier.clone()),
            Fr::from_u256(snapshot.allowlist_root.clone()),
            Fr::from_u256(snapshot.nft_root.clone()),
            Fr::from_u256(snapshot.collection_id.clone()),
            Fr::from_u256(U256::from_u128(env, snapshot.snapshot_ledger as u128)),
            Fr::from_u256(action_context.clone()),
        ];

        let verifier_client = VerifierClient::new(env, &verifier_addr);
        match verifier_client.try_verify_proof_embedded(&proof, &pub_signals) {
            Ok(Ok(true)) => Ok(true),
            _ => Err(GateError::InvalidProof),
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{
        crypto::bls12_381::{G1_SERIALIZED_SIZE, G2_SERIALIZED_SIZE},
        testutils::Address as _,
    };

    /// Test-only mock verifier used strictly in unit tests to isolate
    /// EligibilityGate policy, state-mutation ordering, and replay logic.
    /// Real BLS12-381 Groth16 pairing verification is tested in
    /// `contracts/verifier` and in live testnet E2E tests.
    #[contract]
    pub struct MockVerifier;

    #[derive(Clone)]
    #[contracttype]
    enum MockKey {
        Accept,
        ExpectedSignalCount,
    }

    #[contractimpl]
    impl MockVerifier {
        pub fn set_accept(env: Env, accept: bool) {
            env.storage().instance().set(&MockKey::Accept, &accept);
        }

        pub fn verify_proof_embedded(env: Env, _proof: Proof, pub_signals: Vec<Fr>) -> bool {
            env.storage()
                .instance()
                .set(&MockKey::ExpectedSignalCount, &pub_signals.len());
            env.storage()
                .instance()
                .get(&MockKey::Accept)
                .unwrap_or(false)
        }

        pub fn last_signal_count(env: Env) -> u32 {
            env.storage()
                .instance()
                .get(&MockKey::ExpectedSignalCount)
                .unwrap_or(0)
        }
    }

    fn dummy_proof(env: &Env) -> Proof {
        Proof {
            a: G1Affine::from_array(env, &[0u8; G1_SERIALIZED_SIZE]),
            b: G2Affine::from_array(env, &[0u8; G2_SERIALIZED_SIZE]),
            c: G1Affine::from_array(env, &[0u8; G1_SERIALIZED_SIZE]),
        }
    }

    fn setup(env: &Env) -> (EligibilityGateClient<'_>, MockVerifierClient<'_>) {
        let admin = Address::generate(env);
        let nft = Address::generate(env);
        let verifier_id = env.register(MockVerifier {}, ());
        let gate_id = env.register(EligibilityGate {}, (admin, verifier_id.clone(), nft));
        (
            EligibilityGateClient::new(env, &gate_id),
            MockVerifierClient::new(env, &verifier_id),
        )
    }

    #[test]
    fn valid_claim_consumes_nullifier_and_blocks_replay() {
        let env = Env::default();
        env.mock_all_auths();
        let (gate, verifier) = setup(&env);
        verifier.set_accept(&true);

        let allow_root = U256::from_u32(&env, 1001);
        let nft_root = U256::from_u32(&env, 2002);
        let collection_id = U256::from_u32(&env, 3003);
        let context = U256::from_u32(&env, 4004);
        let nullifier = U256::from_u32(&env, 5005);

        gate.publish_snapshot(&1, &allow_root, &nft_root, &collection_id, &55555);
        gate.set_context_enabled(&context, &true);

        let ok = gate.verify_and_claim(&1, &context, &nullifier, &dummy_proof(&env));
        assert!(ok);
        assert_eq!(verifier.last_signal_count(), 6);
        assert!(gate.is_nullifier_used(&context, &nullifier));
        assert_eq!(gate.claim_count(&context), 1);

        // Replay must fail with distinct NullifierAlreadyUsed error.
        let replay = gate.try_verify_and_claim(&1, &context, &nullifier, &dummy_proof(&env));
        assert_eq!(replay, Err(Ok(GateError::NullifierAlreadyUsed)));
        assert_eq!(gate.claim_count(&context), 1);
    }

    #[test]
    fn invalid_proof_rejected_without_consuming_nullifier() {
        let env = Env::default();
        env.mock_all_auths();
        let (gate, verifier) = setup(&env);
        verifier.set_accept(&false);

        let context = U256::from_u32(&env, 4004);
        let nullifier = U256::from_u32(&env, 5005);
        gate.publish_snapshot(
            &1,
            &U256::from_u32(&env, 11),
            &U256::from_u32(&env, 22),
            &U256::from_u32(&env, 33),
            &999,
        );
        gate.set_context_enabled(&context, &true);

        let res = gate.try_verify_and_claim(&1, &context, &nullifier, &dummy_proof(&env));
        assert_eq!(res, Err(Ok(GateError::InvalidProof)));
        assert!(!gate.is_nullifier_used(&context, &nullifier));
        assert_eq!(gate.claim_count(&context), 0);
    }

    #[test]
    fn rejects_missing_revoked_snapshot_and_unauthorized_context() {
        let env = Env::default();
        env.mock_all_auths();
        let (gate, verifier) = setup(&env);
        verifier.set_accept(&true);

        let context = U256::from_u32(&env, 4004);
        let nullifier = U256::from_u32(&env, 5005);

        // Missing snapshot
        assert_eq!(
            gate.try_verify_and_claim(&99, &context, &nullifier, &dummy_proof(&env)),
            Err(Ok(GateError::SnapshotNotFound))
        );

        gate.publish_snapshot(
            &1,
            &U256::from_u32(&env, 11),
            &U256::from_u32(&env, 22),
            &U256::from_u32(&env, 33),
            &999,
        );

        // Unauthorized context
        assert_eq!(
            gate.try_verify_and_claim(&1, &context, &nullifier, &dummy_proof(&env)),
            Err(Ok(GateError::UnauthorizedContext))
        );

        // Revoked snapshot
        gate.set_context_enabled(&context, &true);
        gate.revoke_snapshot(&1);
        assert_eq!(
            gate.try_verify_and_claim(&1, &context, &nullifier, &dummy_proof(&env)),
            Err(Ok(GateError::SnapshotRevoked))
        );
    }
}

