class Builtin {
    constructor() {
        this.dicts = {};
        this.shards = new Map();
    }

    async loadData() {
        // bg/data/collins.json is not shipped; the EN->TR data is the entr/ shards, loaded on
        // demand by findShardedTerm. Fetching the missing file only produced a 404 per start.
    }

    findTerm(dictname, term) {
        if (!Object.hasOwn(this.dicts, dictname)) return null;
        const dict = this.dicts[dictname];
        // WHY: dict comes from a JSON dictionary file, so its prototype is not under our
        // control. A missing entry means the data never loaded; the caller turns that into
        // a classified failure instead of an exception.
        if (!dict) return null;
        return Object.hasOwn(dict, term) ? JSON.stringify(dict[term]) : null;
    }

    async findShardedTerm(dictname, term) {
        if (!term || typeof term !== 'string') return null;
        const first = term.trim().toLowerCase().charAt(0);
        const shardKey = /^[a-z]$/.test(first) ? first : 'other';
        const cacheKey = `${dictname}:${shardKey}`;

        if (!this.shards.has(cacheKey)) {
            const data = await Builtin.loadData(`/bg/data/${dictname}/${shardKey}.json`);
            if (!data) return undefined;
            this.shards.set(cacheKey, data);
        }

        const shard = this.shards.get(cacheKey);
        return Object.hasOwn(shard, term) ? JSON.stringify(shard[term]) : null;
    }

    static async loadData(path) {
        try {
            let response = await fetch(path);
            if (response.ok === false) return null;
            return await response.json();
        } catch {
            return null;
        }
    }
}
