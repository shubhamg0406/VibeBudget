import { BarChart3, Home, List, Settings } from "lucide-react";
import type { View } from "../../types";

/** The pages of the menu. The address of Entries is still /transactions, so old links and bookmarks work. */
export const NAV_ITEMS: Array<{ id: View; path: string; label: string; icon: typeof Home }> = [
  { id: "dashboard", path: "/", label: "Home", icon: Home },
  { id: "transactions", path: "/transactions", label: "Entries", icon: List },
  { id: "reports", path: "/reports", label: "Reports", icon: BarChart3 },
  { id: "settings", path: "/settings", label: "Settings", icon: Settings },
];
