/* @ts-self-types="./prime_engine.d.ts" */

export class PrimeEngine {
    static __wrap(ptr) {
        ptr = ptr >>> 0;
        const obj = Object.create(PrimeEngine.prototype);
        obj.__wbg_ptr = ptr;
        PrimeEngineFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        PrimeEngineFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_primeengine_free(ptr, 0);
    }
    /**
     * Like tick, but leaves the per-tick event buffers empty. For rebuilding a
     * saved run a slice at a time, so the page can keep drawing while it does.
     * @param {number} n
     * @returns {number}
     */
    catch_up(n) {
        const ret = wasm.primeengine_catch_up(this.__wbg_ptr, n);
        return ret >>> 0;
    }
    /**
     * Gaps counted so far. (A float, because past the history it outgrows 32 bits.)
     * @returns {number}
     */
    current_index() {
        const ret = wasm.primeengine_current_index(this.__wbg_ptr);
        return ret;
    }
    /**
     * The prime the next gap starts at.
     * @returns {number}
     */
    current_prime() {
        const ret = wasm.primeengine_current_prime(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    disc_at_ptr() {
        const ret = wasm.primeengine_disc_at_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    discovery_history_len() {
        const ret = wasm.primeengine_discovery_history_len(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    discovery_history_ptr() {
        const ret = wasm.primeengine_discovery_history_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    dots_len() {
        const ret = wasm.primeengine_dots_len(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Runs of 3+ equal gaps for the chart, as triples: starting prime, length, gap.
     * @returns {number}
     */
    dots_ptr() {
        const ret = wasm.primeengine_dots_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Everything needed to pick the run up where it is, as a list of numbers: the
     * position and every running total. (Below the end of the history the gap
     * index alone is enough: catch_up() rebuilds the rest.)
     * @returns {Float64Array}
     */
    export_state() {
        const ret = wasm.primeengine_export_state(this.__wbg_ptr);
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    /**
     * Decode history primes `from .. from + count` into the window buffer, as far
     * as they are kept and up to 262,144 at a time. Returns how many were written;
     * read them at window_ptr().
     * @param {number} from
     * @param {number} count
     * @returns {number}
     */
    fill_window(from, count) {
        const ret = wasm.primeengine_fill_window(this.__wbg_ptr, from, count);
        return ret >>> 0;
    }
    /**
     * Per gap size: the prime it first follows, 0 if it has not turned up.
     * @returns {number}
     */
    first_at_ptr() {
        const ret = wasm.primeengine_first_at_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    freq_ptr() {
        const ret = wasm.primeengine_freq_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Per gap size (slot = half the gap; gap 1 is slot 0): how many there have been.
     * @returns {number}
     */
    gap_counts_ptr() {
        const ret = wasm.primeengine_gap_counts_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    grid_size() {
        const ret = wasm.primeengine_grid_size(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * True once the sieve has passed the end of the history, so no more primes will be kept.
     * @returns {boolean}
     */
    history_complete() {
        const ret = wasm.primeengine_history_complete(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Pick up a run saved with export_state(). The history has to be complete
     * first (catch_up until history_complete()), since the state holds totals,
     * not primes. False, with nothing changed, if the state does not fit.
     * @param {Float64Array} s
     * @returns {boolean}
     */
    import_state(s) {
        const ptr0 = passArrayF64ToWasm0(s, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.primeengine_import_state(this.__wbg_ptr, ptr0, len0);
        return ret !== 0;
    }
    /**
     * @returns {number}
     */
    largest_idxs_ptr() {
        const ret = wasm.primeengine_largest_idxs_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    largest_keys_ptr() {
        const ret = wasm.primeengine_largest_keys_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    largest_len() {
        const ret = wasm.primeengine_largest_len(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    largest_primes_ptr() {
        const ret = wasm.primeengine_largest_primes_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    last_seen_ptr() {
        const ret = wasm.primeengine_last_seen_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * True once every prime below 2^48 has been counted: the sieve goes no further.
     * @returns {boolean}
     */
    limit_reached() {
        const ret = wasm.primeengine_limit_reached(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @returns {number}
     */
    max_freq() {
        const ret = wasm.primeengine_max_freq(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    max_gap() {
        const ret = wasm.primeengine_max_gap(this.__wbg_ptr);
        return ret >>> 0;
    }
    constructor() {
        const ret = wasm.primeengine_new();
        this.__wbg_ptr = ret >>> 0;
        PrimeEngineFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @returns {number}
     */
    new_disc_idxs_ptr() {
        const ret = wasm.primeengine_new_disc_idxs_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    new_disc_intervals_ptr() {
        const ret = wasm.primeengine_new_disc_intervals_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    new_disc_keys_ptr() {
        const ret = wasm.primeengine_new_disc_keys_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    new_disc_len() {
        const ret = wasm.primeengine_new_disc_len(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The value of history prime number `i` (prime 0 is 2), or 0 if it is not kept.
     * A few hundred additions at most; for reading many in a row use fill_window.
     * @param {number} i
     * @returns {number}
     */
    prime_at(i) {
        const ret = wasm.primeengine_prime_at(this.__wbg_ptr, i);
        return ret >>> 0;
    }
    /**
     * How many primes are kept. These are the ones prime_at and fill_window can reach.
     * @returns {number}
     */
    primes_len() {
        const ret = wasm.primeengine_primes_len(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The newest gaps of the last tick, in a ring of recent_size() entries: the
     * tick's gap number k is at index k % recent_size(), and recent_total() says
     * how many gaps the tick counted.
     * @returns {number}
     */
    recent_ptr() {
        const ret = wasm.primeengine_recent_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    recent_size() {
        const ret = wasm.primeengine_recent_size(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    recent_total() {
        const ret = wasm.primeengine_recent_total(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    records_len() {
        const ret = wasm.primeengine_records_len(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The record gaps so far, as pairs: gap, starting prime.
     * @returns {number}
     */
    records_ptr() {
        const ret = wasm.primeengine_records_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * An engine for replaying a run from the first prime. It keeps no history
     * (the live engine has that), only the running totals.
     * @returns {PrimeEngine}
     */
    static replay() {
        const ret = wasm.primeengine_replay();
        return PrimeEngine.__wrap(ret);
    }
    /**
     * @returns {number}
     */
    size_slots() {
        const ret = wasm.primeengine_size_slots(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The block's layout, in this order: the S_* offsets col_hist, col_count,
     * col_gap_sum, col_start, col_end, col_sexy, col_rmax, norm, norm_n, norm_sum,
     * change, change_n, change_sum, run_count, run_first_p, run_first_gap, run_open,
     * cols_used; then COLS, COL_SLOTS, NORM_BINS, NORM_BIN, CHANGE_RANGE, RUN_MAX;
     * then zz_lo, zz_hi, zz_big, zz_h, zz_span, ZZ_BUCKETS.
     * @returns {Float64Array}
     */
    stats_layout() {
        const ret = wasm.primeengine_stats_layout(this.__wbg_ptr);
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    /**
     * @returns {number}
     */
    stats_len() {
        const ret = wasm.primeengine_stats_len(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The statistics block (see S_*), stats_len() numbers.
     * @returns {number}
     */
    stats_ptr() {
        const ret = wasm.primeengine_stats_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} n
     * @returns {number}
     */
    tick(n) {
        const ret = wasm.primeengine_tick(this.__wbg_ptr, n);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    twin_count() {
        const ret = wasm.primeengine_twin_count(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    unique_pairs() {
        const ret = wasm.primeengine_unique_pairs(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    updated_keys_len() {
        const ret = wasm.primeengine_updated_keys_len(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    updated_keys_ptr() {
        const ret = wasm.primeengine_updated_keys_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    window_ptr() {
        const ret = wasm.primeengine_window_ptr(this.__wbg_ptr);
        return ret >>> 0;
    }
}
if (Symbol.dispose) PrimeEngine.prototype[Symbol.dispose] = PrimeEngine.prototype.free;

function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg___wbindgen_throw_81fc77679af83bc6: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            const offset = table.grow(4);
            table.set(0, undefined);
            table.set(offset + 0, undefined);
            table.set(offset + 1, null);
            table.set(offset + 2, true);
            table.set(offset + 3, false);
        },
    };
    return {
        __proto__: null,
        "./prime_engine_bg.js": import0,
    };
}

const PrimeEngineFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_primeengine_free(ptr >>> 0, 1));

function getArrayF64FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat64ArrayMemory0().subarray(ptr / 8, ptr / 8 + len);
}

let cachedFloat64ArrayMemory0 = null;
function getFloat64ArrayMemory0() {
    if (cachedFloat64ArrayMemory0 === null || cachedFloat64ArrayMemory0.byteLength === 0) {
        cachedFloat64ArrayMemory0 = new Float64Array(wasm.memory.buffer);
    }
    return cachedFloat64ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(ptr, len);
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArrayF64ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 8, 8) >>> 0;
    getFloat64ArrayMemory0().set(arg, ptr / 8);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(ptr, len) {
    numBytesDecoded += len;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
        cachedTextDecoder.decode();
        numBytesDecoded = len;
    }
    return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasm;
function __wbg_finalize_init(instance, module) {
    wasm = instance.exports;
    wasmModule = module;
    cachedFloat64ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = module.ok && expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;


    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('prime_engine_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
