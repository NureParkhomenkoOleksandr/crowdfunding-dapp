# Gas Optimization Benchmark (Before vs After)

- **Compiler:** Solidity 0.8.24 (optimizer enabled, `runs = 200`, `evmVersion = "shanghai"`)
- **Variants:**
  1. **Baseline (`CrowdfundingBaseline`):** Unpacked `Campaign` struct (6 fixed storage slots + string), `string memory`, repeated storage reads, checked counters.
  2. **Opt 1 (`CrowdfundingOpt1`):** Storage struct packing (2 fixed storage slots + string: `address + uint64 + uint8` in slot 0; `uint96 + uint96 + uint32` in slot 1; `mapping => uint96`).
  3. **Opt 1 + Opt 2 (`Crowdfunding` — Production):** Struct packing + `string calldata` + storage pointer & field caching in memory + `unchecked` safe arithmetic.

| Operation | Baseline (gas) | Opt 1: Packing (gas) | Opt 1 vs Baseline | Final: Opt1+Opt2 (gas) | Opt 2 vs Opt 1 | Total Savings vs Baseline |
|---|---:|---:|---:|---:|---:|---:|
| Deployment (`Crowdfunding`) | 1,841,474 | 1,950,914 | +109440 (+5.94%) | 1,823,720 | -127194 (-6.52%) | -17754 (-0.96%) |
| `createCampaign` (1st campaign) | 199,812 | 171,299 | -28513 (-14.27%) | 171,027 | -272 (-0.16%) | -28785 (-14.41%) |
| `createCampaign` (2nd campaign) | 182,712 | 154,199 | -28513 (-15.61%) | 153,927 | -272 (-0.18%) | -28785 (-15.75%) |
| `contribute` (1st contribution) | 100,028 | 59,734 | -40294 (-40.28%) | 58,325 | -1409 (-2.36%) | -41703 (-41.69%) |
| `contribute` (repeat backer) | 43,505 | 41,991 | -1514 (-3.48%) | 40,922 | -1069 (-2.55%) | -2583 (-5.94%) |
| `finalizeCampaign` | 57,270 | 36,129 | -21141 (-36.91%) | 35,659 | -470 (-1.30%) | -21611 (-37.74%) |
| `withdrawFunds` | 46,989 | 44,941 | -2048 (-4.36%) | 44,632 | -309 (-0.69%) | -2357 (-5.02%) |
| `claimReward` | 113,625 | 113,683 | +58 (+0.05%) | 113,255 | -428 (-0.38%) | -370 (-0.33%) |
| `claimRefund` | 39,834 | 39,902 | +68 (+0.17%) | 39,897 | -5 (-0.01%) | +63 (+0.16%) |
| `getCampaigns(0, 5)` (view gas estimate) | 132,657 | 90,994 | -41663 (-31.41%) | 90,534 | -460 (-0.51%) | -42123 (-31.75%) |
