//! Pure protocol math. Instructions load accounts, call these, mutate state
//! and emit events. Each module is mirrored 1:1 in packages/sdk/src/math.

pub mod amm;
pub mod decay;
pub mod fixed;
pub mod haircut;
pub mod margin;
pub mod parlay;
pub mod twap;
