# Genecist: making your own grid cheats

Genecist reads god data as `{"random": [v1, v2, ...]}`. Each number decides one random event, in order. When the list runs out, the last number is used again for every event after that.

A number `v` picks option `i` out of `n` possible options:

```
i = floor(v × n / 4294967296)
```

To get option `i`, send the middle of its range:

```
v = floor((i + 0.5) × 4294967296 / n)
```

## A main-game grid in 7 numbers

On a normal spin, the numbers are used in this order:

| Number | Decides | Options (n) | What to send |
|---|---|---|---|
| 1–6 | Where reels 1–6 stop | 1000 | `floor((stop + 0.5) × 4294967.296)` |
| 7 | Whether a switch symbol lands | 31 | `4294967295` (no switch symbol) |

A reel stopped at `stop` shows strip rows `stop` to `stop + 4`, top to bottom, wrapping from 999 back to 0. The strips are in `genecist-main-game-reels-96.csv` and `genecist-main-game-reels-94.csv`, one row per stop.

After the seventh number, the game makes a few more draws that don't change the result. They reuse `4294967295`, which is fine. The same 7 numbers also work with Chance x2 on: its extra-scatter draw also reuses `4294967295`, which means no extra scatter.

### Example: H5 across the top row

| | Reel 1 | Reel 2 | Reel 3 | Reel 4 | Reel 5 | Reel 6 |
|---|---|---|---|---|---|---|
| Stop | 11 | 119 | 825 | 79 | 44 | 5 |
| Number | 49392123 | 513248591 | 3545495502 | 341449900 | 191126044 | 23622320 |

```json
[{"random": [49392123, 513248591, 3545495502, 341449900, 191126044, 23622320, 4294967295]}]
```

Result: H5 six of a kind on line 1 (20x), 20.7x in total, at both 96% and 94%.

## Limits

- **Only grids that exist on the strips.** Each reel shows 5 consecutive cells of its strip, so you can choose what each reel shows, but not place symbols freely.
- **The two RTPs use slightly different strips.** 53 of the 6,000 cells differ between the 96% and 94% main-game strips. Use the strip for the RTP you're testing.
- **Main game only.** Free spins, Switch Spins and wild multipliers use more draws in an order that depends on the board. Use the presets for those.
- **3 or more scatters start free spins.** The free spins then reuse `4294967295` for every draw, so every free spin shows the same board. That works, but for real free-spin tests use the presets.
