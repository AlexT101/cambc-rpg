// probe-exclusive-attack: may a ranged champion basic-attack and then cast an excludes-walking spell in the same
// turn? A ranged attack spends the walk too (turn.ranged); the question is whether an excludes-walking spell
// (abilities.exclusive) is refused after it, as after a real walk. Team A drafts Prism, Stellar, Tavi and Cassi &
// Issac and stays on its spawn; probe-exclusive-attack-b drafts melee bodies that walk to A's spawn edge and never
// attack. Each A champion, on a turn with a visible enemy within its attack range, alternates:
//   even encounters: attack, then each excludes-walking slot (on the enemy, or a ground spell on its tile), then a walk;
//   odd encounters (control): the excludes-walking cast first, then the attack, then a walk.
// Run (cambc 5.0.1, 2026-12-01):
//   cambc run tools/probes/probe-exclusive-attack tools/probes/probe-exclusive-attack-b \
//     --map maps/generated/ladder-v4/gen-tiny-202611001.map26a --rounds 60 --fuel 50000000 -o <dir>
//   then: unzip -p <dir>/*.repl26a team-a.stdout | tr -d '\000' | grep PROBE
#include <cambc.h>
#include <algorithm>
#include <array>
#include <iostream>
#include <sstream>
#include <string>
#include <type_traits>
#include <vector>

using namespace cambc;

namespace {
std::string name() { return to_string(self().champion_name()); }
std::string flags() {
    auto& me = self();
    auto ab = me.abilities();
    std::ostringstream os;
    os << "mv=" << me.can_move() << " atk=" << me.can_attack() << " cast=" << me.can_cast() << " cd0=" << ab[0].cooldown()
       << " cd1=" << ab[1].cooldown();
    return os.str();
}
template <class F> bool act(const std::string& label, F&& f) {
    std::string res;
    bool ok = false;
    try {
        if constexpr (std::is_void_v<decltype(f())>) f(), res = "OK";
        else res = std::string("OK ret=") + (f() ? "true" : "false");
        ok = true;
    } catch (const cambc::error& e) {
        res = "ERR=" + to_string(e.code()) + " msg=\"" + e.message() + "\"";
    } catch (const std::exception& e) {
        res = std::string("EXC=\"") + e.what() + "\"";
    }
    std::cout << "PROBE " << round_number() << ' ' << name() << " act=" << label << ' ' << res << " | " << flags() << '\n';
    return ok;
}
// The excludes-walking slots of each ranged champion (cambc-rules.yaml champions).
std::vector<int> exclusive_slots(champion_type t) {
    switch (t) {
    case champion_type::prism: return {0, 1};
    case champion_type::stellar: return {0, 1};
    case champion_type::tavi: return {1};
    case champion_type::cassi: return {0};
    default: return {};
    }
}
bool ground_slot(champion_type t, int slot) { return slot == 1 && (t == champion_type::prism || t == champion_type::stellar); }

int encounters = 0;

void turn() {
    auto& me = self();
    if (!me.is_alive()) return;
    const auto slots = exclusive_slots(me.champion_name());
    if (slots.empty()) return;
    std::optional<champion> target;
    for (const auto& e : champions(team::enemy))
        if (e.is_visible() && e.is_alive() && me.position().chebyshev_distance(e.position()) <= me.attack_range()) { target = e; break; }
    if (!target) return;
    const int n = encounters++;
    std::cout << "PROBE " << round_number() << ' ' << name() << " encounter=" << n << (n % 2 ? " cast_first" : " attack_first")
              << " dist=" << me.position().chebyshev_distance(target->position()) << " | " << flags() << '\n';
    auto cast = [&] {
        for (int s : slots) {
            if (!me.abilities()[s].is_ready()) continue;
            const bool ok = ground_slot(me.champion_name(), s)
                ? act("cast" + std::to_string(s) + "_ground", [&] { return me.abilities()[s].use(target->position()); })
                : act("cast" + std::to_string(s) + "_unit", [&] { return me.abilities()[s].use(*target); });
            if (ok) return;
        }
    };
    if (n % 2 == 0) {
        act("attack", [&] { me.attack(*target); });
        cast();
    } else {
        cast();
        act("attack", [&] { me.attack(*target); });
    }
    act("walk", [&] { return me.move_towards(map::spawn_region(team::enemy).positions()[0]); });
}
} // namespace

int main() {
    constexpr std::array picks{champion_draft::prism, champion_draft::stellar, champion_draft::tavi,
                               champion_draft::cassi_and_issac, champion_draft::ryth};
    while (true) {
        try {
            if (is_draft()) {
                const auto chosen = draft::current_draft(team::ally);
                for (auto p : picks)
                    if (std::find(chosen.begin(), chosen.end(), p) == chosen.end()) { draft::pick(p); break; }
            } else turn();
        } catch (const std::exception& e) {
            std::cout << "PROBE error " << e.what() << '\n';
        }
        end_turn();
    }
}
