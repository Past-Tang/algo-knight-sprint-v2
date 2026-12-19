const bidirEngineEntry = './' + 'solver.cjs';
const loadBidirEngine = module.createRequire ? null : require;
const runKnightBidir = loadBidirEngine || require;
runKnightBidir(bidirEngineEntry);
