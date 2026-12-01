// probe-exclusive-attack-b: the passive opponent of probe-exclusive-attack. Drafts melee bodies, walks them to the
// enemy spawn's edge and never acts otherwise.
#include <cambc.h>
#include <algorithm>
#include <array>

int main() {
    using namespace cambc;
    constexpr std::array picks{champion_draft::ryth, champion_draft::marcella, champion_draft::varg, champion_draft::vendetta,
                               champion_draft::ren};
    while (true) {
        try {
            if (is_draft()) {
                const auto chosen = draft::current_draft(team::ally);
                for (auto p : picks)
                    if (std::find(chosen.begin(), chosen.end(), p) == chosen.end()) { draft::pick(p); break; }
            } else if (self().is_alive() && self().can_move()) {
                self().move_towards(map::spawn_region(team::enemy).positions()[0]);
            }
        } catch (...) {
        }
        end_turn();
    }
}
