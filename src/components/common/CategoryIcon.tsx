import React from "react";
import {
  Baby, Banknote, Briefcase, Car, CircleDollarSign, CreditCard, Dumbbell, Film, Fuel, Gift, GraduationCap, HandHeart, HeartPulse, House, Landmark,
  PawPrint, PiggyBank, Plane, Plug, Receipt, Shapes, Shield, Shirt, ShoppingBag, ShoppingCart, Smartphone, Sofa, Sparkles, Star, TrainFront, TrendingUp, Tv, Undo2, Utensils, type LucideIcon,
} from "lucide-react";
import { categoryGroup, type CategoryGroup } from "../../utils/categoryGroups";
import type { Flow } from "../../utils/money";

/** A light tile and a dark icon on it. Each pair has at least 4.5:1. */
const PAIRS = {
  pink: ["#F6DCE4", "#96264E"], green: ["#E3EBDD", "#3E5F34"], orange: ["#FAE4CC", "#8C4A10"], violet: ["#E9DFF0", "#5D3A7C"],
  yellow: ["#FAEBC4", "#755500"], blue: ["#DDE6EC", "#2F556E"], sand: ["#EFE5D8", "#5C4636"],
} as const;
type Look = { icon: LucideIcon; tile: string; ink: string };
const look = (icon: LucideIcon, pair: keyof typeof PAIRS): Look => ({ icon, tile: PAIRS[pair][0], ink: PAIRS[pair][1] });

const BY_GROUP: Record<CategoryGroup, Look> = {
  pets: look(PawPrint, "sand"),
  groceries: look(ShoppingCart, "green"),
  eating: look(Utensils, "orange"),
  phone: look(Smartphone, "blue"),
  subscription: look(Tv, "violet"),
  movies: look(Film, "pink"),
  fun: look(Star, "pink"),
  childcare: look(Baby, "yellow"),
  children: look(Baby, "yellow"),
  education: look(GraduationCap, "blue"),
  fuel: look(Fuel, "orange"),
  insurance: look(Shield, "blue"),
  car: look(Car, "blue"),
  transport: look(TrainFront, "blue"),
  travel: look(Plane, "blue"),
  utilities: look(Plug, "yellow"),
  housing: look(House, "sand"),
  home: look(Sofa, "sand"),
  fitness: look(Dumbbell, "green"),
  health: look(HeartPulse, "pink"),
  beauty: look(Sparkles, "pink"),
  clothes: look(Shirt, "violet"),
  gifts: look(Gift, "pink"),
  donations: look(HandHeart, "pink"),
  shopping: look(ShoppingBag, "violet"),
  tax: look(Landmark, "sand"),
  membership: look(Receipt, "sand"),
  loans: look(CreditCard, "sand"),
  bills: look(Receipt, "sand"),
};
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
  const group = categoryGroup(name); return group ? BY_GROUP[group] : look(Shapes, "sand");
};

/** A category as a small tile. Only for the eye: the name always stands beside it. */
export const CategoryIcon: React.FC<{ name: string; flow?: Flow; size?: number }> = ({ name, flow, size = 36 }) => {
  const { icon: Icon, tile, ink } = categoryLook(name, flow);
  return <span aria-hidden data-category-icon className="grid shrink-0 place-items-center" style={{ width: size, height: size, borderRadius: size / 3, background: tile, color: ink }}><Icon size={Math.round(size * 0.53)} strokeWidth={1.9} /></span>;
};
