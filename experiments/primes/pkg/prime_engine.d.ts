/* tslint:disable */
/* eslint-disable */

export class PrimeEngine {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Like tick, but leaves the per-tick event buffers empty. For rebuilding a
     * saved run a slice at a time, so the page can keep drawing while it does.
     */
    catch_up(n: number): number;
    /**
     * Gaps counted so far. (A float, because past the history it outgrows 32 bits.)
     */
    current_index(): number;
    /**
     * The prime the next gap starts at.
     */
    current_prime(): number;
    disc_at_ptr(): number;
    discovery_history_len(): number;
    discovery_history_ptr(): number;
    dots_len(): number;
    /**
     * Runs of 3+ equal gaps for the chart, as triples: starting prime, length, gap.
     */
    dots_ptr(): number;
    /**
     * Everything needed to pick the run up where it is, as a list of numbers: the
     * position and every running total. (Below the end of the history the gap
     * index alone is enough: catch_up() rebuilds the rest.)
     */
    export_state(): Float64Array;
    /**
     * Decode history primes `from .. from + count` into the window buffer, as far
     * as they are kept and up to 262,144 at a time. Returns how many were written;
     * read them at window_ptr().
     */
    fill_window(from: number, count: number): number;
    /**
     * Per gap size: the prime it first follows, 0 if it has not turned up.
     */
    first_at_ptr(): number;
    freq_ptr(): number;
    /**
     * Per gap size (slot = half the gap; gap 1 is slot 0): how many there have been.
     */
    gap_counts_ptr(): number;
    grid_size(): number;
    /**
     * True once the sieve has passed the end of the history, so no more primes will be kept.
     */
    history_complete(): boolean;
    /**
     * Pick up a run saved with export_state(). The history has to be complete
     * first (catch_up until history_complete()), since the state holds totals,
     * not primes. False, with nothing changed, if the state does not fit.
     */
    import_state(s: Float64Array): boolean;
    largest_idxs_ptr(): number;
    largest_keys_ptr(): number;
    largest_len(): number;
    largest_primes_ptr(): number;
    last_seen_ptr(): number;
    /**
     * True once every prime below 2^48 has been counted: the sieve goes no further.
     */
    limit_reached(): boolean;
    max_freq(): number;
    max_gap(): number;
    constructor();
    new_disc_idxs_ptr(): number;
    new_disc_intervals_ptr(): number;
    new_disc_keys_ptr(): number;
    new_disc_len(): number;
    /**
     * The value of history prime number `i` (prime 0 is 2), or 0 if it is not kept.
     * A few hundred additions at most; for reading many in a row use fill_window.
     */
    prime_at(i: number): number;
    /**
     * How many primes are kept. These are the ones prime_at and fill_window can reach.
     */
    primes_len(): number;
    /**
     * The newest gaps of the last tick, in a ring of recent_size() entries: the
     * tick's gap number k is at index k % recent_size(), and recent_total() says
     * how many gaps the tick counted.
     */
    recent_ptr(): number;
    recent_size(): number;
    recent_total(): number;
    records_len(): number;
    /**
     * The record gaps so far, as pairs: gap, starting prime.
     */
    records_ptr(): number;
    /**
     * An engine for replaying a run from the first prime. It keeps no history
     * (the live engine has that), only the running totals.
     */
    static replay(): PrimeEngine;
    size_slots(): number;
    /**
     * The block's layout, in this order: the S_* offsets col_hist, col_count,
     * col_gap_sum, col_start, col_end, col_sexy, col_rmax, norm, norm_n, norm_sum,
     * change, change_n, change_sum, run_count, run_first_p, run_first_gap, run_open,
     * cols_used; then COLS, COL_SLOTS, NORM_BINS, NORM_BIN, CHANGE_RANGE, RUN_MAX;
     * then zz_lo, zz_hi, zz_big, zz_h, zz_span, ZZ_BUCKETS.
     */
    stats_layout(): Float64Array;
    stats_len(): number;
    /**
     * The statistics block (see S_*), stats_len() numbers.
     */
    stats_ptr(): number;
    tick(n: number): number;
    twin_count(): number;
    unique_pairs(): number;
    updated_keys_len(): number;
    updated_keys_ptr(): number;
    window_ptr(): number;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_primeengine_free: (a: number, b: number) => void;
    readonly primeengine_catch_up: (a: number, b: number) => number;
    readonly primeengine_current_index: (a: number) => number;
    readonly primeengine_current_prime: (a: number) => number;
    readonly primeengine_disc_at_ptr: (a: number) => number;
    readonly primeengine_discovery_history_len: (a: number) => number;
    readonly primeengine_discovery_history_ptr: (a: number) => number;
    readonly primeengine_dots_len: (a: number) => number;
    readonly primeengine_dots_ptr: (a: number) => number;
    readonly primeengine_export_state: (a: number) => [number, number];
    readonly primeengine_fill_window: (a: number, b: number, c: number) => number;
    readonly primeengine_first_at_ptr: (a: number) => number;
    readonly primeengine_freq_ptr: (a: number) => number;
    readonly primeengine_gap_counts_ptr: (a: number) => number;
    readonly primeengine_grid_size: (a: number) => number;
    readonly primeengine_history_complete: (a: number) => number;
    readonly primeengine_import_state: (a: number, b: number, c: number) => number;
    readonly primeengine_largest_idxs_ptr: (a: number) => number;
    readonly primeengine_largest_keys_ptr: (a: number) => number;
    readonly primeengine_largest_len: (a: number) => number;
    readonly primeengine_largest_primes_ptr: (a: number) => number;
    readonly primeengine_last_seen_ptr: (a: number) => number;
    readonly primeengine_limit_reached: (a: number) => number;
    readonly primeengine_max_freq: (a: number) => number;
    readonly primeengine_max_gap: (a: number) => number;
    readonly primeengine_new: () => number;
    readonly primeengine_new_disc_idxs_ptr: (a: number) => number;
    readonly primeengine_new_disc_intervals_ptr: (a: number) => number;
    readonly primeengine_new_disc_keys_ptr: (a: number) => number;
    readonly primeengine_new_disc_len: (a: number) => number;
    readonly primeengine_prime_at: (a: number, b: number) => number;
    readonly primeengine_primes_len: (a: number) => number;
    readonly primeengine_recent_ptr: (a: number) => number;
    readonly primeengine_recent_size: (a: number) => number;
    readonly primeengine_recent_total: (a: number) => number;
    readonly primeengine_records_len: (a: number) => number;
    readonly primeengine_records_ptr: (a: number) => number;
    readonly primeengine_replay: () => number;
    readonly primeengine_size_slots: (a: number) => number;
    readonly primeengine_stats_layout: (a: number) => [number, number];
    readonly primeengine_stats_len: (a: number) => number;
    readonly primeengine_stats_ptr: (a: number) => number;
    readonly primeengine_tick: (a: number, b: number) => number;
    readonly primeengine_twin_count: (a: number) => number;
    readonly primeengine_unique_pairs: (a: number) => number;
    readonly primeengine_updated_keys_len: (a: number) => number;
    readonly primeengine_updated_keys_ptr: (a: number) => number;
    readonly primeengine_window_ptr: (a: number) => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
