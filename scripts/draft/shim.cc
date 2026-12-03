// Our bot's draft for the browser: the bot's own map_features.cc and draft_model.h, built to WASM with the bot's
// toolchain and flags by scripts/draft/build-draft.mjs. The caller fills draft_input() as
//   int32 W, H, sym, sx, sy, sw, sh, picks, camps; W*H tile bytes; camps x int32 (type, x, y), both teams' camps,
// then draft_run() returns the pick count and leaves the team and every champion's terms behind the other exports; -2 where the
// bot's measure throws (unconnected spawns: the bot would fall back to its tables), -1 on input out of range.
#include <cstring>
#include "draft_model.h"
#include "map_features.cc"

namespace {
alignas(8) unsigned char input[4 * 9 + 128 * 128 + 12 * 128 * 128];
std::int32_t team[5];
double raw[aph::mapfeat::count];
// Per model feature: its z, and each champion's linear term on it (w[c][k] z[k]); each champion's bias b[c]; and
// the pair synergies, syn[i][j] both ways (the team's score is its members' b + w.z and its pairs' syn).
constexpr int NC = aph::draft_model::champions;
double z[aph::draft_model::features];
double contrib[NC][aph::draft_model::features];
double base[NC];
double syn[NC][NC];
} // namespace

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))
EXPORT(draft_input) void* draft_input() { return input; }
EXPORT(draft_team) void* draft_team() { return team; }
EXPORT(draft_raw) void* draft_raw() { return raw; }
EXPORT(draft_z) void* draft_z() { return z; }
EXPORT(draft_contrib) void* draft_contrib() { return contrib; }
EXPORT(draft_base) void* draft_base() { return base; }
EXPORT(draft_syn) void* draft_syn() { return syn; }
EXPORT(draft_features) int draft_features() { return aph::draft_model::features; }
EXPORT(draft_raw_count) int draft_raw_count() { return aph::mapfeat::count; }
// NUL-separated: the model's features, then its champions (champion_draft order).
EXPORT(draft_names) const char* draft_names() {
    static char names[4096];
    if (!names[0]) {
        char* p = names;
        for (const char* n : aph::draft_model::feature_names) p = std::strcpy(p, n) + std::strlen(n) + 1;
        for (const char* n : aph::draft_model::champion_names) p = std::strcpy(p, n) + std::strlen(n) + 1;
    }
    return names;
}

EXPORT(draft_run) int draft_run() {
    using namespace aph::mapfeat;
    namespace m = aph::draft_model;
    std::int32_t h[9];
    std::memcpy(h, input, sizeof h);
    Input in;
    in.W = h[0], in.H = h[1], in.sym = h[2], in.sx = h[3], in.sy = h[4], in.sw = h[5], in.sh = h[6];
    const int picks = h[7], camps = h[8];
    if (in.W <= 0 || in.H <= 0 || in.W > 128 || in.H > 128 || camps < 0 || camps > in.W * in.H) return -1;
    const unsigned char* t = input + sizeof h;
    in.t.assign(t, t + in.W * in.H);
    const unsigned char* c = t + in.W * in.H;
    for (int i = 0; i < camps; ++i) {
        std::int32_t v[3];
        std::memcpy(v, c + 12 * i, 12);
        in.camps.push_back({v[0], v[1], v[2]});
    }
    std::memset(team, 0, sizeof team), std::memset(contrib, 0, sizeof contrib), std::memset(base, 0, sizeof base), std::memset(syn, 0, sizeof syn);
    // As the bot measures (draft.cc model::measure): only what its model reads, crystal travel allowed.
    std::array<double, count> measured;
    try {
        measured = compute(in, nullptr, true, model_features());
    } catch (...) {
        return -2;
    }
    std::memcpy(raw, measured.data(), sizeof raw);
    const auto chosen = model_team(measured, picks);
    // model_team's z, for the terms.
    for (int k = 0; k < m::features; ++k) {
        double v = measured[static_cast<std::size_t>(slots[static_cast<std::size_t>(k)])];
        if (std::isfinite(v)) v = m::transforms[k] == m::tf_log ? std::log(std::max(v, 1.0)) : m::transforms[k] == m::tf_log1p ? std::log1p(std::max(v, 0.0)) : v;
        v = (v - m::mean[k]) / m::sd[k];
        z[k] = std::isfinite(v) ? std::max(-4.0, std::min(4.0, v)) : 0.0;
    }
    const m::PickModel* model = nullptr;
    for (const auto& p : m::models)
        if (p.picks == picks) model = &p;
    for (std::size_t i = 0; i < chosen.size() && i < 5; ++i) team[i] = chosen[i];
    if (model)
        for (int c = 0; c < NC; ++c) {
            base[c] = model->b[c];
            for (int k = 0; k < m::features; ++k) contrib[c][k] = model->w[c][k] * z[k];
            for (int d = 0; d < NC; ++d)
                if (d != c) syn[c][d] = model->syn[m::pair(std::min(c, d), std::max(c, d))];
        }
    return static_cast<int>(chosen.size());
}
