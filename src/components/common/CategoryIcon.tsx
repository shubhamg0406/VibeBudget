import React from "react";
import {
  Baby, Banknote, Briefcase, Car, CircleDollarSign, CreditCard, Dumbbell, Film, Fuel, Gift, GraduationCap, HandHeart, HeartPulse, House, Landmark,
  PawPrint, PiggyBank, Plane, Plug, Receipt, Shapes, Shield, Shirt, ShoppingBag, ShoppingCart, Smartphone, Sofa, Sparkles, Star, TrainFront, TrendingUp, Tv, Undo2, Utensils, type LucideIcon,
} from "lucide-react";
import type { Flow } from "../../utils/money";

/** A light tile and a dark icon on it. Each pair has at least 4.5:1. */
const PAIRS = {
  pink: ["#F6DCE4", "#96264E"], green: ["#E3EBDD", "#3E5F34"], orange: ["#FAE4CC", "#8C4A10"], violet: ["#E9DFF0", "#5D3A7C"],
  yellow: ["#FAEBC4", "#755500"], blue: ["#DDE6EC", "#2F556E"], sand: ["#EFE5D8", "#5C4636"],
} as const;
type Look = { icon: LucideIcon; tile: string; ink: string };
const look = (icon: LucideIcon, pair: keyof typeof PAIRS): Look => ({ icon, tile: PAIRS[pair][0], ink: PAIRS[pair][1] });

// The first match wins, so the narrower words come first. Names with none of these words get the neutral icon.
const BY_NAME: Array<[RegExp, Look]> = [
  [/pet\b|pets|\bvet\b|\bdog|\bcat\b|\bcats\b/, look(PawPrint, "sand")],
  [/grocer|supermarket|\bfood\b/, look(ShoppingCart, "green")],
  [/eating|dining|restaurant|takeout|take-out|coffee|cafe|café|lunch|\bbars?\b/, look(Utensils, "orange")],
  [/phone|internet|mobile|wifi|wi-fi|telecom/, look(Smartphone, "blue")],
  [/subscription|streaming|software|\btv\b/, look(Tv, "violet")],
  [/movie|cinema|concert|entertainment/, look(Film, "pink")],
  [/\bfun\b|hobb|leisure|party|games?\b/, look(Star, "pink")],
  [/child|\bkids?\b|baby|daycare|toys?\b/, look(Baby, "yellow")],
  [/school|education|tuition|course|books?\b/, look(GraduationCap, "blue")],
  [/\bfuel|petrol|gasoline|\bgas\b/, look(Fuel, "orange")],
  [/insurance/, look(Shield, "blue")],
  [/\bcars?\b|vehicle|parking|\bauto\b/, look(Car, "blue")],
  [/transport|transit|commut|\bbus\b|\btrains?\b|taxi|uber/, look(TrainFront, "blue")],
  [/travel|holiday|vacation|flight|hotel|\btrips?\b/, look(Plane, "blue")],
  [/electric|hydro|water|utilit|heating|energy|power/, look(Plug, "yellow")],
  [/\brent\b|mortgage|housing|\bhouse\b|strata|condo/, look(House, "sand")],
  [/furnitur|household|\bhome\b|garden|maintenance|repair/, look(Sofa, "sand")],
  [/gym|fitness|sport/, look(Dumbbell, "green")],
  [/health|medical|doctor|\bdent|pharma|medicine/, look(HeartPulse, "pink")],
  [/beauty|personal care|\bhair|cosmetic|salon|spa\b/, look(Sparkles, "pink")],
  [/cloth|shoes|fashion/, look(Shirt, "violet")],
  [/gift|present/, look(Gift, "pink")],
  [/donation|charity/, look(HandHeart, "pink")],
  [/shopping|amazon/, look(ShoppingBag, "violet")],
  [/tax|government/, look(Landmark, "sand")],
  [/fees?\b|bank|interest|loan|debt|credit/, look(CreditCard, "sand")],
  [/bills?\b/, look(Receipt, "sand")],
];
const INCOME: Array<[RegExp, Look]> = [
  [/refund|reimburs|cashback/, look(Undo2, "green")], [/freelance|side|business|contract/, look(Briefcase, "green")],
  [/interest|dividend|invest/, look(TrendingUp, "green")], [/gift/, look(Gift, "green")], [/salary|wage|\bpay|bonus/, look(Banknote, "green")],
];
const SAVED: Array<[RegExp, Look]> = [[/saving|emergency|rainy/, look(PiggyBank, "yellow")]];

/** The icon and colours of a category, from its name. */
export const categoryLook = (name: string, flow: Flow = "spent"): Look => {
  const text = (name || "").toLowerCase(); const find = (list: Array<[RegExp, Look]>) => list.find(([words]) => words.test(text))?.[1];
  if (flow === "made") return find(INCOME) || look(CircleDollarSign, "green");
  if (flow === "invested") return find(SAVED) || look(TrendingUp, "yellow");
  return find(BY_NAME) || look(Shapes, "sand");
};

/** A category as a small tile. Only for the eye: the name always stands beside it. */
export const CategoryIcon: React.FC<{ name: string; flow?: Flow; size?: number }> = ({ name, flow, size = 36 }) => {
  const { icon: Icon, tile, ink } = categoryLook(name, flow);
  return <span aria-hidden data-category-icon className="grid shrink-0 place-items-center" style={{ width: size, height: size, borderRadius: size / 3, background: tile, color: ink }}><Icon size={Math.round(size * 0.53)} strokeWidth={1.9} /></span>;
};
