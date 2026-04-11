import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Upload, Download, Plus, Trophy, Activity, Target, Users, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Image as ImageIcon, X, Flame, Shield, Calendar, Trash2, Edit2, Star, Swords, TrendingUp, Award, Zap, Timer, Camera, RefreshCw, Home, Plane, UserCircle, ArrowUp, ArrowDown, Settings, Palette, Check, BarChart3, FileImage, Search, Lock, Unlock, Crown, Medal, Sun, Moon, GitBranch, Sparkles, TrendingDown, MapPin, Eye, Menu, GripVertical, RotateCcw, Globe, AlertTriangle } from 'lucide-react';
import { Button } from './components/ui/button';
import { cn } from './lib/utils';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from './components/ui/card';
import { motion, AnimatePresence } from 'motion/react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend, ReferenceLine, RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis, LineChart, Line } from 'recharts';

const POSITION_COLORS: Record<string, string> = {
  'Goalkeeper': '#8b5cf6',
  'Defender': '#3b82f6',
  'Midfielder': '#f59e0b',
  'Attacker': '#10b981',
};

const POSITION_LABELS: Record<string, string> = {
  'Goalkeeper': 'GK',
  'Defender': 'DEF',
  'Midfielder': 'MID',
  'Attacker': 'ATT',
};

interface Season {
  id: number;
  name: string;
  team_name?: string | null;
  team_color?: string | null;
  created_at: string;
}

interface TeamTheme {
  primary: string;
  light: string;
  name_he: string;
}

// Country → teams mapping for season creation flow
const COUNTRIES: Record<string, { flag: string; teams: string[]; localCompetitions: string[] }> = {
  'Israel': {
    flag: '🇮🇱',
    teams: ['מכבי חיפה', 'מכבי תל אביב', 'הפועל תל אביב', "בית\"ר ירושלים", 'הפועל באר שבע', 'מכבי פתח תקווה', 'הפועל חיפה', 'בני יהודה', 'מכבי נתניה', 'אירוני קרית שמונה', 'הפועל ירושלים', 'הפועל חדרה', 'FC אשדוד', 'סקציה נס ציונה'],
    localCompetitions: ["Ligat Ha'Al", 'State Cup', 'Toto Cup', 'Super Cup'],
  },
  'England': {
    flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
    teams: ['Manchester United', 'Manchester City', 'Liverpool', 'Arsenal', 'Chelsea', 'Tottenham', 'Newcastle United', 'Aston Villa', 'West Ham', 'Brighton', 'Everton', 'Leicester City', 'Wolverhampton', 'Leeds United'],
    localCompetitions: ['Premier League', 'FA Cup', 'EFL Cup', 'Community Shield'],
  },
  'Spain': {
    flag: '🇪🇸',
    teams: ['Real Madrid', 'Barcelona', 'Atletico Madrid', 'Sevilla', 'Real Sociedad', 'Real Betis', 'Valencia', 'Athletic Bilbao', 'Villarreal'],
    localCompetitions: ['La Liga', 'Copa del Rey', 'Supercopa de España'],
  },
  'Germany': {
    flag: '🇩🇪',
    teams: ['Bayern Munich', 'Borussia Dortmund', 'RB Leipzig', 'Bayer Leverkusen', 'Eintracht Frankfurt', 'VfB Stuttgart', 'Schalke 04'],
    localCompetitions: ['Bundesliga', 'DFB-Pokal', 'DFL-Supercup'],
  },
  'Italy': {
    flag: '🇮🇹',
    teams: ['Juventus', 'AC Milan', 'Inter Milan', 'Napoli', 'Roma', 'Lazio', 'Atalanta', 'Fiorentina'],
    localCompetitions: ['Serie A', 'Coppa Italia', 'Supercoppa Italiana'],
  },
  'France': {
    flag: '🇫🇷',
    teams: ['Paris Saint-Germain', 'PSG', 'Marseille', 'Lyon', 'Monaco', 'Lille'],
    localCompetitions: ['Ligue 1', 'Coupe de France', 'Trophée des Champions'],
  },
  'Portugal': {
    flag: '🇵🇹',
    teams: ['Benfica', 'Porto', 'Sporting CP'],
    localCompetitions: ['Liga Portugal', 'Taça de Portugal', 'Supertaça'],
  },
  'Netherlands': {
    flag: '🇳🇱',
    teams: ['Ajax', 'PSV', 'Feyenoord'],
    localCompetitions: ['Eredivisie', 'KNVB Cup', 'Johan Cruyff Shield'],
  },
  'Scotland': {
    flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿',
    teams: ['Celtic', 'Rangers'],
    localCompetitions: ['Scottish Premiership', 'Scottish Cup', 'Scottish League Cup'],
  },
  'Turkey': {
    flag: '🇹🇷',
    teams: ['Galatasaray', 'Fenerbahce', 'Besiktas'],
    localCompetitions: ['Süper Lig', 'Turkish Cup', 'Turkish Super Cup'],
  },
  'Argentina': {
    flag: '🇦🇷',
    teams: ['Boca Juniors', 'River Plate'],
    localCompetitions: ['Liga Profesional', 'Copa Argentina', 'Trofeo de Campeones'],
  },
  'Brazil': {
    flag: '🇧🇷',
    teams: ['Flamengo', 'Palmeiras', 'Santos'],
    localCompetitions: ['Brasileirão', 'Copa do Brasil', 'Supercopa do Brasil'],
  },
};

const EUROPEAN_COMPETITIONS = ['Champions League', 'CL Qualifiers', 'Europa League', 'EL Qualifiers', 'Conference League', 'ECL Qualifiers'];

// Build reverse lookup: team name → country
const TEAM_COUNTRY_MAP: Record<string, string> = {};
for (const [country, data] of Object.entries(COUNTRIES)) {
  for (const team of data.teams) {
    TEAM_COUNTRY_MAP[team] = country;
  }
}

const TEAM_THEMES: Record<string, TeamTheme> = {
  // Israeli teams
  'מכבי חיפה':        { primary: '#006633', light: '#e6f4ec', name_he: 'מכבי חיפה' },
  'מכבי תל אביב':     { primary: '#0057A8', light: '#e6f0fa', name_he: 'מכבי תל אביב' },
  'הפועל תל אביב':    { primary: '#DC2626', light: '#fef2f2', name_he: 'הפועל תל אביב' },
  "בית\"ר ירושלים":   { primary: '#92400E', light: '#fef9ee', name_he: "בית\"ר ירושלים" },
  'הפועל באר שבע':    { primary: '#DC2626', light: '#fef2f2', name_he: 'הפועל באר שבע' },
  'מכבי פתח תקווה':   { primary: '#B45309', light: '#fffbeb', name_he: 'מכבי פתח תקווה' },
  'הפועל חיפה':       { primary: '#DC2626', light: '#fef2f2', name_he: 'הפועל חיפה' },
  'בני יהודה':        { primary: '#B45309', light: '#fffbeb', name_he: 'בני יהודה' },
  'מכבי נתניה':       { primary: '#1D4ED8', light: '#eff6ff', name_he: 'מכבי נתניה' },
  'אירוני קרית שמונה': { primary: '#1D4ED8', light: '#eff6ff', name_he: 'אירוני קרית שמונה' },
  'הפועל ירושלים':    { primary: '#DC2626', light: '#fef2f2', name_he: 'הפועל ירושלים' },
  'הפועל חדרה':       { primary: '#DC2626', light: '#fef2f2', name_he: 'הפועל חדרה' },
  'FC אשדוד':         { primary: '#7C3AED', light: '#f5f3ff', name_he: 'FC אשדוד' },
  'סקציה נס ציונה':   { primary: '#DC2626', light: '#fef2f2', name_he: 'סקציה נס ציונה' },
  // England
  'Manchester United':  { primary: '#DA291C', light: '#fef2f2', name_he: 'מנצ\'סטר יונייטד' },
  'Manchester City':    { primary: '#6CABDD', light: '#eff6ff', name_he: 'מנצ\'סטר סיטי' },
  'Liverpool':          { primary: '#C8102E', light: '#fef2f2', name_he: 'ליברפול' },
  'Arsenal':            { primary: '#EF0107', light: '#fef2f2', name_he: 'ארסנל' },
  'Chelsea':            { primary: '#034694', light: '#eff6ff', name_he: 'צ\'לסי' },
  'Tottenham':          { primary: '#132257', light: '#eef2ff', name_he: 'טוטנהאם' },
  'Newcastle United':   { primary: '#241F20', light: '#f3f3f3', name_he: 'ניוקאסל' },
  'Aston Villa':        { primary: '#670E36', light: '#fdf2f8', name_he: 'אסטון וילה' },
  'West Ham':           { primary: '#7A263A', light: '#fdf2f8', name_he: 'ווסטהאם' },
  'Brighton':           { primary: '#0057B8', light: '#eff6ff', name_he: 'ברייטון' },
  'Everton':            { primary: '#003399', light: '#eff6ff', name_he: 'אברטון' },
  'Leicester City':     { primary: '#003090', light: '#eff6ff', name_he: 'לסטר סיטי' },
  'Wolverhampton':      { primary: '#FDB913', light: '#fffbeb', name_he: 'וולבס' },
  'Leeds United':       { primary: '#FFCD00', light: '#fffbeb', name_he: 'לידס' },
  // Spain
  'Real Madrid':        { primary: '#FEBE10', light: '#fffbeb', name_he: 'ריאל מדריד' },
  'Barcelona':          { primary: '#A50044', light: '#fdf2f8', name_he: 'ברצלונה' },
  'Atletico Madrid':    { primary: '#CB3524', light: '#fef2f2', name_he: 'אתלטיקו מדריד' },
  'Sevilla':            { primary: '#D4021D', light: '#fef2f2', name_he: 'סביליה' },
  'Real Sociedad':      { primary: '#0067B1', light: '#eff6ff', name_he: 'ריאל סוסיאדד' },
  'Real Betis':         { primary: '#00954C', light: '#e6f4ec', name_he: 'ריאל בטיס' },
  'Valencia':           { primary: '#EE3524', light: '#fef2f2', name_he: 'ולנסיה' },
  'Athletic Bilbao':    { primary: '#EE2523', light: '#fef2f2', name_he: 'אתלטיק בילבאו' },
  'Villarreal':         { primary: '#FFE114', light: '#fffbeb', name_he: 'ויאריאל' },
  // Germany
  'Bayern Munich':      { primary: '#DC052D', light: '#fef2f2', name_he: 'באיירן מינכן' },
  'Borussia Dortmund':  { primary: '#FDE100', light: '#fffbeb', name_he: 'דורטמונד' },
  'RB Leipzig':         { primary: '#DD0741', light: '#fef2f2', name_he: 'לייפציג' },
  'Bayer Leverkusen':   { primary: '#E32221', light: '#fef2f2', name_he: 'לברקוזן' },
  'Eintracht Frankfurt': { primary: '#E1000F', light: '#fef2f2', name_he: 'פרנקפורט' },
  'VfB Stuttgart':      { primary: '#E32219', light: '#fef2f2', name_he: 'שטוטגרט' },
  'Schalke 04':         { primary: '#004D9D', light: '#eff6ff', name_he: 'שאלקה' },
  // Italy
  'Juventus':           { primary: '#000000', light: '#f3f3f3', name_he: 'יובנטוס' },
  'AC Milan':           { primary: '#FB090B', light: '#fef2f2', name_he: 'מילאן' },
  'Inter Milan':        { primary: '#010E80', light: '#eef2ff', name_he: 'אינטר מילאן' },
  'Napoli':             { primary: '#12A0D7', light: '#ecfeff', name_he: 'נאפולי' },
  'Roma':               { primary: '#8E1F2F', light: '#fdf2f8', name_he: 'רומא' },
  'Lazio':              { primary: '#87D8F7', light: '#ecfeff', name_he: 'לאציו' },
  'Atalanta':           { primary: '#1E71B8', light: '#eff6ff', name_he: 'אטאלנטה' },
  'Fiorentina':         { primary: '#482F8E', light: '#f5f3ff', name_he: 'פיורנטינה' },
  // France
  'Paris Saint-Germain': { primary: '#004170', light: '#eff6ff', name_he: 'פריז סן ז\'רמן' },
  'PSG':                { primary: '#004170', light: '#eff6ff', name_he: 'פריז סן ז\'רמן' },
  'Marseille':          { primary: '#2FAEE0', light: '#ecfeff', name_he: 'מרסיי' },
  'Lyon':               { primary: '#1A56DB', light: '#eff6ff', name_he: 'ליון' },
  'Monaco':             { primary: '#E7242C', light: '#fef2f2', name_he: 'מונאקו' },
  'Lille':              { primary: '#E2001A', light: '#fef2f2', name_he: 'ליל' },
  // Portugal
  'Benfica':            { primary: '#FF0000', light: '#fef2f2', name_he: 'בנפיקה' },
  'Porto':              { primary: '#003893', light: '#eff6ff', name_he: 'פורטו' },
  'Sporting CP':        { primary: '#009A44', light: '#e6f4ec', name_he: 'ספורטינג' },
  // Netherlands
  'Ajax':               { primary: '#D2122E', light: '#fef2f2', name_he: 'אייאקס' },
  'PSV':                { primary: '#EE1C25', light: '#fef2f2', name_he: 'פ.ס.וו' },
  'Feyenoord':          { primary: '#EE1C25', light: '#fef2f2', name_he: 'פאיינורד' },
  // Scotland
  'Celtic':             { primary: '#008000', light: '#e6f4ec', name_he: 'סלטיק' },
  'Rangers':            { primary: '#0000FF', light: '#eff6ff', name_he: 'ריינג\'רס' },
  // Turkey
  'Galatasaray':        { primary: '#FFC72C', light: '#fffbeb', name_he: 'גלטסראי' },
  'Fenerbahce':         { primary: '#FFED00', light: '#fffbeb', name_he: 'פנרבחצ\'ה' },
  'Besiktas':           { primary: '#000000', light: '#f3f3f3', name_he: 'בשיקטאש' },
  // South America
  'Boca Juniors':       { primary: '#003DA5', light: '#eff6ff', name_he: 'בוקה ג\'וניורס' },
  'River Plate':        { primary: '#D4001E', light: '#fef2f2', name_he: 'ריבר פלייט' },
  'Flamengo':           { primary: '#E01E23', light: '#fef2f2', name_he: 'פלמנגו' },
  'Palmeiras':          { primary: '#006437', light: '#e6f4ec', name_he: 'פלמיראס' },
  'Santos':             { primary: '#1C1C1C', light: '#f3f3f3', name_he: 'סנטוס' },
};

const DEFAULT_THEME: TeamTheme = { primary: '#059669', light: '#d1fae5', name_he: '' };

function getTeamTheme(teamName?: string | null, teamColor?: string | null): TeamTheme {
  if (!teamName) return DEFAULT_THEME;
  if (TEAM_THEMES[teamName]) return TEAM_THEMES[teamName];
  if (teamColor) return { primary: teamColor, light: teamColor + '22', name_he: teamName };
  return DEFAULT_THEME;
}

const ALL_TEAM_NAMES = Object.keys(TEAM_THEMES);

// Dominance Index calculation - reusable across components
function calcMatchDominance(m: { possession: number; xg: number; pass_accuracy: number; total_shots: number; clear_cut_chances: number }): { score: number; breakdown: { label: string; value: number; contribution: number }[] } {
  const factors: { label: string; value: number; contribution: number }[] = [];
  let score = 0;
  let count = 0;
  if (m.possession > 0) { const c = (m.possession / 100) * 25; score += c; count++; factors.push({ label: 'Possession', value: m.possession, contribution: Number(((c / 25) * 100).toFixed(0)) }); }
  if (m.xg > 0) { const c = Math.min(m.xg / 3, 1) * 25; score += c; count++; factors.push({ label: 'xG', value: m.xg, contribution: Number(((c / 25) * 100).toFixed(0)) }); }
  if (m.pass_accuracy > 0) { const c = (m.pass_accuracy / 100) * 20; score += c; count++; factors.push({ label: 'Pass Accuracy', value: m.pass_accuracy, contribution: Number(((c / 20) * 100).toFixed(0)) }); }
  if (m.total_shots > 0) { const c = Math.min(m.total_shots / 20, 1) * 15; score += c; count++; factors.push({ label: 'Shots', value: m.total_shots, contribution: Number(((c / 15) * 100).toFixed(0)) }); }
  if (m.clear_cut_chances > 0) { const c = Math.min(m.clear_cut_chances / 5, 1) * 15; score += c; count++; factors.push({ label: 'Clear Cut Chances', value: m.clear_cut_chances, contribution: Number(((c / 15) * 100).toFixed(0)) }); }
  const finalScore = count > 0 ? (score / count) * (100 / 25) : 0;
  return { score: finalScore, breakdown: factors };
}

const TEAM_ENGLISH_NAMES: Record<string, string> = {
  'מכבי חיפה': 'Maccabi Haifa',
  'מכבי תל אביב': 'Maccabi Tel Aviv',
  'הפועל תל אביב': 'Hapoel Tel Aviv',
  "בית\"ר ירושלים": 'Beitar Jerusalem',
  'הפועל באר שבע': 'Hapoel Beer Sheva',
  'מכבי פתח תקווה': 'Maccabi Petah Tikva',
  'הפועל חיפה': 'Hapoel Haifa',
  'בני יהודה': 'Bnei Yehuda',
  'מכבי נתניה': 'Maccabi Netanya',
  'אירוני קרית שמונה': 'Ironi Kiryat Shmona',
  'הפועל ירושלים': 'Hapoel Jerusalem',
  'הפועל חדרה': 'Hapoel Hadera',
  'FC אשדוד': 'FC Ashdod',
  'סקציה נס ציונה': 'Sektzia Nes Tziona',
  // World teams already have English keys, map Hebrew names
  'מנצ\'סטר יונייטד': 'Manchester United',
  'מנצ\'סטר סיטי': 'Manchester City',
  'ליברפול': 'Liverpool',
  'ארסנל': 'Arsenal',
  'צ\'לסי': 'Chelsea',
  'טוטנהאם': 'Tottenham',
  'ריאל מדריד': 'Real Madrid',
  'ברצלונה': 'Barcelona',
  'באיירן מינכן': 'Bayern Munich',
  'יובנטוס': 'Juventus',
  'פריז סן ז\'רמן': 'Paris Saint-Germain',
  'אינטר מילאן': 'Inter Milan',
  'מילאן': 'AC Milan',
  'נאפולי': 'Napoli',
  'דורטמונד': 'Borussia Dortmund',
};

// Core competitions always shown in competition selector
const CORE_COMPETITIONS = ["Ligat Ha'Al", 'State Cup', 'Toto Cup', 'Super Cup', 'Champions League', 'CL Qualifiers', 'Europa League', 'EL Qualifiers', 'Conference League', 'ECL Qualifiers'];

// All known competitions (including country-specific ones)
const ALL_KNOWN_COMPETITIONS = [
  ...CORE_COMPETITIONS,
  // England
  'Premier League', 'FA Cup', 'EFL Cup', 'Community Shield',
  // Spain
  'La Liga', 'Copa del Rey', 'Supercopa de España',
  // Germany
  'Bundesliga', 'DFB-Pokal', 'DFL-Supercup',
  // Italy
  'Serie A', 'Coppa Italia', 'Supercoppa Italiana',
  // France
  'Ligue 1', 'Coupe de France', 'Trophée des Champions',
  // Portugal
  'Liga Portugal', 'Taça de Portugal', 'Supertaça',
  // Netherlands
  'Eredivisie', 'KNVB Cup', 'Johan Cruyff Shield',
  // Scotland
  'Scottish Premiership', 'Scottish Cup', 'Scottish League Cup',
  // Turkey
  'Süper Lig', 'Turkish Cup', 'Turkish Super Cup',
  // Argentina
  'Liga Profesional', 'Copa Argentina', 'Trofeo de Campeones',
  // Brazil
  'Brasileirão', 'Copa do Brasil', 'Supercopa do Brasil',
];

// Backward compat alias
const KNOWN_COMPETITIONS = ALL_KNOWN_COMPETITIONS;

// League competitions (show position, not stage)
const LEAGUE_COMPETITIONS = new Set([
  "Ligat Ha'Al", 'Premier League', 'La Liga', 'Bundesliga', 'Serie A', 'Ligue 1',
  'Liga Portugal', 'Eredivisie', 'Scottish Premiership', 'Süper Lig', 'Liga Profesional', 'Brasileirão',
]);

// Result rank for cup competitions (lower = better)
const CUP_RESULT_RANK: Record<string, number> = {
  'winner': 1, 'position-1': 1,
  'runner-up': 2, 'position-2': 2,
  'semi-final': 3,
  'quarter-final': 4,
  'round-of-16': 5,
  'playoff': 6,
  'league-stage': 7,
  'group-stage': 7,
  'qualifying-round': 8,
  'qualified': 9,
  'not-qualified': 10,
  'other': 11,
};

const CUP_RESULT_LABEL: Record<string, string> = {
  'winner': 'Winner', 'position-1': 'Winner',
  'runner-up': 'Runner Up', 'position-2': 'Runner Up',
  'semi-final': 'Semi Final',
  'quarter-final': 'Quarter Final',
  'round-of-16': 'Round of 16',
  'playoff': 'Playoff',
  'league-stage': 'League Stage',
  'group-stage': 'League Stage',
  'qualifying-round': 'Qualifying Round',
  'qualified': 'Qualified',
  'not-qualified': 'Not Qualified',
  'other': 'Other',
};

interface CompetitionTheme {
  color: string;      // text color
  bg: string;         // background class
  border: string;     // border class
  accent: string;     // hex color for accents
}

const COMPETITION_THEMES: Record<string, CompetitionTheme> = {
  "Ligat Ha'Al":       { color: 'text-emerald-400',  bg: 'bg-emerald-500/15', border: 'border-emerald-500/30', accent: '#10b981' },
  'Champions League':  { color: 'text-indigo-400',   bg: 'bg-indigo-500/15',  border: 'border-indigo-500/30',  accent: '#6366f1' },
  'CL Qualifiers':     { color: 'text-sky-400',      bg: 'bg-sky-500/15',     border: 'border-sky-500/30',     accent: '#38bdf8' },
  'Europa League':     { color: 'text-orange-400',   bg: 'bg-orange-500/15',  border: 'border-orange-500/30',  accent: '#f97316' },
  'EL Qualifiers':     { color: 'text-amber-500',    bg: 'bg-amber-500/15',   border: 'border-amber-500/30',   accent: '#f59e0b' },
  'Conference League': { color: 'text-lime-400',     bg: 'bg-lime-500/15',    border: 'border-lime-500/30',    accent: '#84cc16' },
  'ECL Qualifiers':    { color: 'text-teal-400',     bg: 'bg-teal-500/15',    border: 'border-teal-500/30',    accent: '#14b8a6' },
  'Super Cup':         { color: 'text-amber-400',    bg: 'bg-amber-500/15',   border: 'border-amber-500/30',   accent: '#f59e0b' },
  'State Cup':         { color: 'text-orange-400',   bg: 'bg-orange-500/15',  border: 'border-orange-500/30',  accent: '#f97316' },
  'Toto Cup':          { color: 'text-orange-400',   bg: 'bg-orange-500/15',  border: 'border-orange-500/30',  accent: '#f97316' },
  // England
  'Premier League':    { color: 'text-purple-400',   bg: 'bg-purple-500/15',  border: 'border-purple-500/30',  accent: '#a855f7' },
  'FA Cup':            { color: 'text-red-400',      bg: 'bg-red-500/15',     border: 'border-red-500/30',     accent: '#ef4444' },
  'EFL Cup':           { color: 'text-green-400',    bg: 'bg-green-500/15',   border: 'border-green-500/30',   accent: '#22c55e' },
  'Community Shield':  { color: 'text-amber-400',    bg: 'bg-amber-500/15',   border: 'border-amber-500/30',   accent: '#f59e0b' },
  // Spain
  'La Liga':           { color: 'text-orange-400',   bg: 'bg-orange-500/15',  border: 'border-orange-500/30',  accent: '#f97316' },
  'Copa del Rey':      { color: 'text-red-400',      bg: 'bg-red-500/15',     border: 'border-red-500/30',     accent: '#ef4444' },
  'Supercopa de España': { color: 'text-amber-400',  bg: 'bg-amber-500/15',   border: 'border-amber-500/30',   accent: '#f59e0b' },
  // Germany
  'Bundesliga':        { color: 'text-red-400',      bg: 'bg-red-500/15',     border: 'border-red-500/30',     accent: '#ef4444' },
  'DFB-Pokal':         { color: 'text-yellow-400',   bg: 'bg-yellow-500/15',  border: 'border-yellow-500/30',  accent: '#eab308' },
  'DFL-Supercup':      { color: 'text-amber-400',    bg: 'bg-amber-500/15',   border: 'border-amber-500/30',   accent: '#f59e0b' },
  // Italy
  'Serie A':           { color: 'text-blue-400',     bg: 'bg-blue-500/15',    border: 'border-blue-500/30',    accent: '#3b82f6' },
  'Coppa Italia':      { color: 'text-green-400',    bg: 'bg-green-500/15',   border: 'border-green-500/30',   accent: '#22c55e' },
  'Supercoppa Italiana': { color: 'text-amber-400',  bg: 'bg-amber-500/15',   border: 'border-amber-500/30',   accent: '#f59e0b' },
  // France
  'Ligue 1':           { color: 'text-blue-400',     bg: 'bg-blue-500/15',    border: 'border-blue-500/30',    accent: '#3b82f6' },
  'Coupe de France':   { color: 'text-red-400',      bg: 'bg-red-500/15',     border: 'border-red-500/30',     accent: '#ef4444' },
  'Trophée des Champions': { color: 'text-amber-400', bg: 'bg-amber-500/15',  border: 'border-amber-500/30',  accent: '#f59e0b' },
  // Portugal
  'Liga Portugal':     { color: 'text-green-400',    bg: 'bg-green-500/15',   border: 'border-green-500/30',   accent: '#22c55e' },
  'Taça de Portugal':  { color: 'text-red-400',      bg: 'bg-red-500/15',     border: 'border-red-500/30',     accent: '#ef4444' },
  'Supertaça':         { color: 'text-amber-400',    bg: 'bg-amber-500/15',   border: 'border-amber-500/30',   accent: '#f59e0b' },
  // Netherlands
  'Eredivisie':        { color: 'text-orange-400',   bg: 'bg-orange-500/15',  border: 'border-orange-500/30',  accent: '#f97316' },
  'KNVB Cup':          { color: 'text-orange-400',   bg: 'bg-orange-500/15',  border: 'border-orange-500/30',  accent: '#f97316' },
  'Johan Cruyff Shield': { color: 'text-amber-400',  bg: 'bg-amber-500/15',  border: 'border-amber-500/30',   accent: '#f59e0b' },
  // Scotland
  'Scottish Premiership': { color: 'text-blue-400',  bg: 'bg-blue-500/15',   border: 'border-blue-500/30',    accent: '#3b82f6' },
  'Scottish Cup':      { color: 'text-blue-400',     bg: 'bg-blue-500/15',    border: 'border-blue-500/30',    accent: '#3b82f6' },
  'Scottish League Cup': { color: 'text-cyan-400',   bg: 'bg-cyan-500/15',    border: 'border-cyan-500/30',    accent: '#06b6d4' },
  // Turkey
  'Süper Lig':         { color: 'text-red-400',      bg: 'bg-red-500/15',     border: 'border-red-500/30',     accent: '#ef4444' },
  'Turkish Cup':       { color: 'text-red-400',      bg: 'bg-red-500/15',     border: 'border-red-500/30',     accent: '#ef4444' },
  'Turkish Super Cup': { color: 'text-amber-400',    bg: 'bg-amber-500/15',   border: 'border-amber-500/30',   accent: '#f59e0b' },
  // Argentina
  'Liga Profesional':  { color: 'text-sky-400',      bg: 'bg-sky-500/15',     border: 'border-sky-500/30',     accent: '#38bdf8' },
  'Copa Argentina':    { color: 'text-sky-400',      bg: 'bg-sky-500/15',     border: 'border-sky-500/30',     accent: '#38bdf8' },
  'Trofeo de Campeones': { color: 'text-amber-400',  bg: 'bg-amber-500/15',  border: 'border-amber-500/30',   accent: '#f59e0b' },
  // Brazil
  'Brasileirão':       { color: 'text-green-400',    bg: 'bg-green-500/15',   border: 'border-green-500/30',   accent: '#22c55e' },
  'Copa do Brasil':    { color: 'text-yellow-400',   bg: 'bg-yellow-500/15',  border: 'border-yellow-500/30',  accent: '#eab308' },
  'Supercopa do Brasil': { color: 'text-amber-400',  bg: 'bg-amber-500/15',   border: 'border-amber-500/30',  accent: '#f59e0b' },
};

const DEFAULT_COMPETITION_THEME: CompetitionTheme = { color: 'text-gray-400', bg: 'bg-gray-500/15', border: 'border-gray-500/30', accent: '#6b7280' };

function getCompetitionTheme(competition: string): CompetitionTheme {
  return COMPETITION_THEMES[competition] || DEFAULT_COMPETITION_THEME;
}

function getRatingColor(rating: number): string {
  if (rating >= 7) return 'text-emerald-400';
  if (rating >= 6) return 'text-amber-400';
  return 'text-rose-400';
}

function getRatingBg(rating: number): string {
  if (rating >= 7) return 'bg-emerald-500/15';
  if (rating >= 6) return 'bg-amber-500/15';
  return 'bg-rose-500/15';
}

function CompetitionEditor({ initial, onSave, onCancel, theme, seasons, currentSeasonId, teamName, onNotify }: {
  initial: string[];
  onSave: (comps: string[]) => void;
  onCancel: () => void;
  theme: { primary: string };
  seasons?: { id: number; name: string }[];
  currentSeasonId?: number;
  teamName?: string | null;
  onNotify?: (notification: { title: string; message: string; type: 'success' | 'warning' | 'error' | 'info' }) => void;
}) {
  const [selected, setSelected] = useState<string[]>(initial);
  const [custom, setCustom] = useState('');

  const copyFromSeason = async (seasonId: number) => {
    try {
      const res = await fetch(`/api/seasons/${seasonId}/competitions`);
      const comps = await res.json();
      const compNames: string[] = comps.map((c: any) => c.competition);
      if (compNames.length === 0) {
        onNotify?.({ title: 'No Competitions', message: 'No competitions found in that season', type: 'info' });
        return;
      }
      setSelected(prev => {
        const merged = [...prev];
        compNames.forEach((c: string) => { if (!merged.includes(c)) merged.push(c); });
        return merged;
      });
    } catch (e) {
      console.error('Failed to copy competitions:', e);
    }
  };

  const otherSeasons = seasons?.filter(s => s.id !== currentSeasonId) || [];

  return (
    <div className="space-y-4">
      {otherSeasons.length > 0 && (
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Copy from another season</label>
          <select
            className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
            value=""
            onChange={(e) => { if (e.target.value) copyFromSeason(Number(e.target.value)); }}
          >
            <option value="">Select season to copy from...</option>
            {otherSeasons.map(s => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(() => {
          const country = teamName ? TEAM_COUNTRY_MAP[teamName] : undefined;
          const countryData = country ? COUNTRIES[country] : undefined;
          const localComps = countryData ? countryData.localCompetitions : CORE_COMPETITIONS;
          const displayComps = [...localComps, ...EUROPEAN_COMPETITIONS];
          // Also include any selected comps not in displayComps
          const allDisplayed = [...displayComps, ...selected.filter(c => !displayComps.includes(c) && ALL_KNOWN_COMPETITIONS.includes(c))];
          return [...new Set(allDisplayed)];
        })().map(comp => (
          <button
            key={comp}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border",
              selected.includes(comp)
                ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-400"
                : "bg-gray-800/50 border-gray-700/30 text-gray-400 hover:bg-gray-700/50 hover:text-white"
            )}
            onClick={() => setSelected(prev => prev.includes(comp) ? prev.filter(c => c !== comp) : [...prev, comp])}
          >
            {comp}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <input
          type="text"
          placeholder="Add custom competition..."
          className="flex-1 border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && custom.trim() && !selected.includes(custom.trim())) {
              setSelected(prev => [...prev, custom.trim()]);
              setCustom('');
            }
          }}
        />
        <Button variant="ghost" size="sm" className="text-emerald-400 hover:text-emerald-300 px-2" onClick={() => {
          if (custom.trim() && !selected.includes(custom.trim())) {
            setSelected(prev => [...prev, custom.trim()]);
            setCustom('');
          }
        }}>
          <Plus className="w-4 h-4" />
        </Button>
      </div>
      {selected.filter(c => !KNOWN_COMPETITIONS.includes(c)).length > 0 && (
        <div className="flex flex-wrap gap-1">
          {selected.filter(c => !KNOWN_COMPETITIONS.includes(c)).map(c => (
            <span key={c} className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/20 border border-emerald-500/50 text-emerald-400 text-xs">
              {c}
              <button onClick={() => setSelected(prev => prev.filter(x => x !== c))} className="hover:text-white">
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button onClick={() => onSave(selected)} style={{ backgroundColor: theme.primary }}>Save</Button>
      </div>
    </div>
  );
}

interface TeamStats {
  average_possession: number;
  shot_conversion: number;
  xg: number;
  oppda: number;
  goals_for?: number;
  goals_against?: number;
  matches_played?: number;
  total_yellow_cards?: number;
  total_red_cards?: number;
  shots_on_target_pct?: string | null;
  total_shots_on_target?: number;
  total_shots?: number;
  penalties_scored?: number;
  penalties_won?: number;
  avg_corners?: string;
  avg_fouls?: string;
  crossing_accuracy?: string | null;
  total_crosses_completed?: number;
  total_crosses_total?: number;
  avg_clear_cut_chances?: string;
  avg_pass_accuracy?: string;
  avg_woodwork?: string;
  avg_final_third_passes?: string;
  avg_offsides?: string;
  total_own_goals?: number;
}

interface PlayerStat {
  id: number;
  name: string;
  goals: number;
  assists: number;
  matches_played: number;
  position?: string | null;
  avg_rating?: number | null;
  yellow_cards?: number;
  red_cards?: number;
}

interface StreakMatch {
  id?: number;
  opponent: string;
  match_date: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  goals?: number;
  assists?: number;
}

interface Streaks {
  overallWinStreak: number;
  overallWinStreakMatches: StreakMatch[];
  leagueWinStreak: number;
  leagueWinStreakMatches: StreakMatch[];
  cleanSheetStreak: number;
  cleanSheetStreakMatches: StreakMatch[];
  topScoringStreak: { name: string; maxMatches: number; maxGoals: number; matches: StreakMatch[] } | null;
  topAssistStreak: { name: string; maxMatches: number; maxAssists: number; matches: StreakMatch[] } | null;
  bestScoringStreak?: { name: string; maxMatches: number; maxGoals: number; matches: StreakMatch[] } | null;
  bestAssistStreak?: { name: string; maxMatches: number; maxAssists: number; matches: StreakMatch[] } | null;
  bestOverallWinStreak?: number;
  bestOverallWinStreakMatches?: StreakMatch[];
  bestLeagueWinStreak?: number;
  bestLeagueWinStreakMatches?: StreakMatch[];
  bestCleanSheetStreak?: number;
  bestCleanSheetStreakMatches?: StreakMatch[];
}

interface Match {
  id: number;
  opponent: string;
  competition: string;
  match_date: string;
  goals_for: number;
  goals_against: number;
  possession: number;
  xg: number;
  oppda: number;
  shot_conversion: number;
  shots_on_target: number;
  total_shots: number;
  penalties_won: number;
  penalties_scored: number;
  corners: number;
  fouls: number;
  crosses_completed: number;
  crosses_total: number;
  clear_cut_chances: number;
  pass_accuracy: number;
  woodwork: number;
  final_third_passes: number;
  offsides: number;
  own_goals: number;
  venue: string;
  opponent_manager: string;
  opponent_formation: string;
  scorers: { name: string; goals: number }[];
  player_stats?: { player_id: number; name: string; goals: number; assists: number; rating?: number; yellow_cards?: number; red_cards?: number }[];
  goal_events?: { id?: number; player_name: string; minute: number; is_own_goal: boolean; is_penalty: boolean; assist_player_id?: number | null; assist_player_name?: string | null }[];
}

export default function App() {
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selectedSeason, setSelectedSeason] = useState<Season | null>(null);
  const [selectedCompetition, setSelectedCompetition] = useState<string>('All');
  const [teamStats, setTeamStats] = useState<TeamStats | null>(null);
  const [playerStats, setPlayerStats] = useState<PlayerStat[]>([]);
  const [streaks, setStreaks] = useState<Streaks | null>(null);
  const [lastMatch, setLastMatch] = useState<Match | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const uploadProgressRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadText, setUploadText] = useState('');
  const [uploadImages, setUploadImages] = useState<string[]>([]);
  const [appVersion, setAppVersion] = useState<string>('');
  const [isSyncing, setIsSyncing] = useState(false);

  const [isNearBottom, setIsNearBottom] = useState(false);
  const [newSeasonName, setNewSeasonName] = useState('');
  const [newSeasonCountry, setNewSeasonCountry] = useState('');
  const [newSeasonTeam, setNewSeasonTeam] = useState('');
  const [newSeasonColor, setNewSeasonColor] = useState('#059669');
  const [isCreatingSeason, setIsCreatingSeason] = useState(false);
  const [seasonCreateMode, setSeasonCreateMode] = useState<'choose' | 'manual' | 'from_previous'>('choose');
  const [showAllScorers, setShowAllScorers] = useState(false);
  const [showAllAssisters, setShowAllAssisters] = useState(false);
  const [showAllAppearances, setShowAllAppearances] = useState(false);
  const [showAppearancesByMonth, setShowAppearancesByMonth] = useState(false);
  const [showAllImpact, setShowAllImpact] = useState(false);
  const [showTeamProfileInfo, setShowTeamProfileInfo] = useState(false);
  const [statDrillDown, setStatDrillDown] = useState<{ title: string; key: string; venue?: 'home' | 'away'; resultFilter?: 'W' | 'D' | 'L' } | null>(null);
  const [showGoalContribDetails, setShowGoalContribDetails] = useState(false);
  const [showLastMatchAdvanced, setShowLastMatchAdvanced] = useState(false);
  const [addingGoalForPlayer, setAddingGoalForPlayer] = useState<{ index: number; name: string } | null>(null);
  const [newGoalMinute, setNewGoalMinute] = useState('');
  const [pendingGoalAssist, setPendingGoalAssist] = useState<{ playerIndex: number; playerName: string; minute: number; isPenalty: boolean } | null>(null);
  const [addingNewGoalEvent, setAddingNewGoalEvent] = useState<{ isOwnGoal: boolean } | null>(null);
  const [newGoalEventName, setNewGoalEventName] = useState('');
  const [newGoalEventMinute, setNewGoalEventMinute] = useState('');
  const [addingAssistForPlayer, setAddingAssistForPlayer] = useState<{ index: number; name: string } | null>(null);
  const [streakDetail, setStreakDetail] = useState<{ title: string; matches: StreakMatch[]; playerName?: string; statKey?: 'goals' | 'assists' } | null>(null);
  const [statDetailModal, setStatDetailModal] = useState<{ label: string; statKey: string; unit?: string; higherIsBetter: boolean } | null>(null);
  const [showAllRatings, setShowAllRatings] = useState(false);
  const [addingCardType, setAddingCardType] = useState<'yellow' | 'red' | null>(null);
  const [showMomentumOrForm, setShowMomentumOrForm] = useState<'momentum' | 'form'>('momentum');
  const [isSideNavOpen, setIsSideNavOpen] = useState(false);
  
  // State for adding player to match
  const [isAddingPlayer, setIsAddingPlayer] = useState(false);
  const [playerSearchQuery, setPlayerSearchQuery] = useState('');
  const [allPlayers, setAllPlayers] = useState<{ id: number; name: string; position: string | null }[]>([]);
  const [newPlayerName, setNewPlayerName] = useState('');
  const [newPlayerPosition, setNewPlayerPosition] = useState('');

  // State for editing matches and monthly summary
  const [editingMatch, setEditingMatch] = useState<Match | null>(null);
  const [expandedMatchId, setExpandedMatchId] = useState<number | null>(null);
  const [advancedStatsMatchId, setAdvancedStatsMatchId] = useState<number | null>(null);
  const [viewingMatchId, setViewingMatchId] = useState<number | null>(null);
  const [matchSortKey, setMatchSortKey] = useState<string>('date');
  const [matchSortDir, setMatchSortDir] = useState<'asc' | 'desc'>('desc');
  const [showAllMatches, setShowAllMatches] = useState(false);
  const [showMonthlySummary, setShowMonthlySummary] = useState(false);
  const [summaryMonth, setSummaryMonth] = useState<string>('');
  const [summaryStartMonth, setSummaryStartMonth] = useState<string>('');
  const [summaryEndMonth, setSummaryEndMonth] = useState<string>('');

  // State for player card
  const [selectedPlayerCard, setSelectedPlayerCard] = useState<PlayerStat | null>(null);
  const [isEditingPlayerName, setIsEditingPlayerName] = useState(false);
  const [editingPlayerName, setEditingPlayerName] = useState('');
  const [playerCardGoalFilter, setPlayerCardGoalFilter] = useState(false);
  const [seasonPlayerSearch, setSeasonPlayerSearch] = useState('');
  const [showMissingDataPlayers, setShowMissingDataPlayers] = useState(false);
  const [showMatchCountAnomalies, setShowMatchCountAnomalies] = useState(false);
  const [matchCountAnomalies, setMatchCountAnomalies] = useState<any[]>([]);

  // State for player merge conflict dialog
  const [mergeConflict, setMergeConflict] = useState<{
    currentPlayer: { id: number; name: string; position: string | null; stats: { matches: number; goals: number; assists: number; avg_rating: number | null } };
    existingPlayer: { id: number; name: string; position: string | null; stats: { matches: number; goals: number; assists: number; avg_rating: number | null } };
    newName: string;
  } | null>(null);

  // State for image lightbox
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  // State for player card match editing
  const [editingPlayerMatchId, setEditingPlayerMatchId] = useState<number | null>(null);
  const [editingPlayerMatchStats, setEditingPlayerMatchStats] = useState<{ goals: string; assists: string; rating: string; yellow_cards: string; red_cards: string }>({ goals: '0', assists: '0', rating: '0', yellow_cards: '0', red_cards: '0' });

  // Goal timing data
  const [goalTiming, setGoalTiming] = useState<Record<string, number> | null>(null);
  const [goalTimingDetails, setGoalTimingDetails] = useState<Record<string, { player_name: string; minute: number; opponent: string; match_date: string; score: string; is_penalty: boolean }[]> | null>(null);
  const [selectedGoalPeriod, setSelectedGoalPeriod] = useState<string | null>(null);
  const [hasGoalTimingData, setHasGoalTimingData] = useState(false);
  const [selectedPositionChart, setSelectedPositionChart] = useState<{ position: string; type: 'goals' | 'assists' } | null>(null);
  const [hoveredPieSegment, setHoveredPieSegment] = useState<{ type: 'goals' | 'assists'; index: number } | null>(null);
  const [expandedVenue, setExpandedVenue] = useState<'home' | 'away' | null>(null);
  const [venueResultFilter, setVenueResultFilter] = useState<'W' | 'D' | 'L' | null>(null);
  const [summaryExpandedMatchId, setSummaryExpandedMatchId] = useState<number | null>(null);
  const [summaryHighlightMatchId, setSummaryHighlightMatchId] = useState<number | null>(null);

  // Per-player per-competition card suspension data
  const [playerCardsByCompetition, setPlayerCardsByCompetition] = useState<Record<number, Record<string, { yellows: number; reds: number; threshold: number; suspended: number }>>>({});

  // Season competitions & trophies
  const [newSeasonCompetitions, setNewSeasonCompetitions] = useState<string[]>([]);
  const [newCustomCompetition, setNewCustomCompetition] = useState('');
  const [seasonCompetitions, setSeasonCompetitions] = useState<{ id: number; season_id: number; competition: string }[]>([]);
  const [seasonTrophies, setSeasonTrophies] = useState<{ id: number; season_id: number; competition: string; result: string; details?: string }[]>([]);
  const [showSeasonSummary, setShowSeasonSummary] = useState(false);
  const [seasonSummaryData, setSeasonSummaryData] = useState<any>(null);
  const [showTrophyForm, setShowTrophyForm] = useState(false);
  const [trophyCompetition, setTrophyCompetition] = useState('');
  const [trophyResult, setTrophyResult] = useState('');
  const [trophyDetails, setTrophyDetails] = useState('');
  const [showCompetitionSetup, setShowCompetitionSetup] = useState(false);
  const [showSeasonFinale, setShowSeasonFinale] = useState(false);

  // Manager rival feature
  const [selectedManager, setSelectedManager] = useState<string | null>(null);
  const [managerData, setManagerData] = useState<any>(null);
  const [seasonManagers, setSeasonManagers] = useState<any[]>([]);
  const [showOtherManagers, setShowOtherManagers] = useState(false);
  const [expandedOtherManager, setExpandedOtherManager] = useState<string | null>(null);

  // Opponent H2H feature
  const [selectedOpponent, setSelectedOpponent] = useState<string | null>(null);
  const [opponentH2HData, setOpponentH2HData] = useState<any>(null);
  const [loadingH2H, setLoadingH2H] = useState(false);

  // In-app notification modal
  const [notificationModal, setNotificationModal] = useState<{
    title: string;
    message: string;
    type: 'success' | 'warning' | 'error' | 'info';
    onConfirm?: () => void;
    confirmLabel?: string;
    showCancel?: boolean;
    secondaryAction?: { label: string; onClick: () => void };
  } | null>(null);

  // Player name resolution modal (for OCR ambiguous names)
  const [playerResolveModal, setPlayerResolveModal] = useState<{
    queue: { name: string; options: string[] }[];
    currentIndex: number;
    resolutions: Record<string, string>;
    onComplete: (resolutions: Record<string, string>) => void;
    selectedOption: string;
  } | null>(null);

  // Generic confirm modal (for in-app confirm/prompt replacements)
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    danger?: boolean;
    inputPlaceholder?: string;
    inputValue?: string;
    onConfirm: (value?: string) => void;
  } | null>(null);

  // Manager suggestions for edit modal
  const [managerSuggestions, setManagerSuggestions] = useState<{ opponentManagers: string[]; allManagers: string[] }>({ opponentManagers: [], allManagers: [] });
  const [showManagerSuggestions, setShowManagerSuggestions] = useState(false);

  // Undo toast for deletions
  const [undoToast, setUndoToast] = useState<{
    message: string;
    undoAction: () => Promise<void>;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const undoToastRef = useRef<typeof undoToast>(null);
  undoToastRef.current = undoToast;

  const showUndoToast = (message: string, undoAction: () => Promise<void>, duration = 8000) => {
    // Clear previous toast timer
    if (undoToastRef.current?.timer) clearTimeout(undoToastRef.current.timer);
    const timer = setTimeout(() => setUndoToast(null), duration);
    setUndoToast({ message, undoAction, timer });
  };

  const dismissUndoToast = () => {
    if (undoToast?.timer) clearTimeout(undoToast.timer);
    setUndoToast(null);
  };

  // Editing trophy on main page
  const [editingTrophy, setEditingTrophy] = useState<any | null>(null);
  const [editTrophyResult, setEditTrophyResult] = useState('');
  const [editTrophyDetails, setEditTrophyDetails] = useState('');

  // Standalone trophy (not tied to a season)
  const [showStandaloneTrophyForm, setShowStandaloneTrophyForm] = useState(false);
  const [standaloneTrophySeasonId, setStandaloneTrophySeasonId] = useState<number | null>(null);
  const [standaloneTrophyLabel, setStandaloneTrophyLabel] = useState('');
  const [standaloneTrophyCompetition, setStandaloneTrophyCompetition] = useState('');
  const [standaloneTrophyResult, setStandaloneTrophyResult] = useState('');
  const [standaloneTrophyDetails, setStandaloneTrophyDetails] = useState('');

  // Trophy section expansion on main page
  const [trophySectionExpanded, setTrophySectionExpanded] = useState(false);
  const [expandedTrophyComp, setExpandedTrophyComp] = useState<string | null>(null);

  // Bulk delete mode for matches
  const [bulkDeleteMode, setBulkDeleteMode] = useState(false);
  const [selectedMatchIds, setSelectedMatchIds] = useState<Set<number>>(new Set());

  // Season settings
  const [showSeasonSettings, setShowSeasonSettings] = useState(false);
  const [editSeasonName, setEditSeasonName] = useState('');
  const [editTeamName, setEditTeamName] = useState('');
  const [editTeamColor, setEditTeamColor] = useState('#059669');

  // Hall of Fame
  const [showHallOfFame, setShowHallOfFame] = useState(false);
  const [hallOfFameData, setHallOfFameData] = useState<any>(null);
  const [loadingHallOfFame, setLoadingHallOfFame] = useState(false);
  const [hofTab, setHofTab] = useState<'trophies' | 'scorers' | 'assists' | 'appearances' | 'legends' | 'records' | 'players'>('trophies');
  const [hofPlayerSearch, setHofPlayerSearch] = useState('');
  const [hofPlayerMatches, setHofPlayerMatches] = useState<any[] | null>(null);
  const [hofPlayerMatchesLoading, setHofPlayerMatchesLoading] = useState(false);
  const [hofSplitMode, setHofSplitMode] = useState(false);
  const [hofSplitSelected, setHofSplitSelected] = useState<Set<number>>(new Set());
  const [hofSplitNewName, setHofSplitNewName] = useState('');
  const [hofMatchSort, setHofMatchSort] = useState<'date' | 'season'>('date');
  const [hofShowAll, setHofShowAll] = useState<Record<string, boolean>>({});
  const [showHofAddForm, setShowHofAddForm] = useState(false);
  const [hofNewEntry, setHofNewEntry] = useState({ category: 'legend', playerName: '', value: '', numericValue: '', detail: '', shirtNumber: '', rwGoals: '', rwAssists: '', rwApps: '' });
  const [editingHofEntry, setEditingHofEntry] = useState<any>(null);

  // Team overview feature
  const [showTeamOverview, setShowTeamOverview] = useState(false);
  const [teamOverviewData, setTeamOverviewData] = useState<any>(null);
  const [loadingTeamOverview, setLoadingTeamOverview] = useState(false);
  const [homeCompetitionFilter, setHomeCompetitionFilter] = useState<string>('All');

  // Player Power Rankings
  const [showPowerRankings, setShowPowerRankings] = useState(false);
  const [powerRankingsData, setPowerRankingsData] = useState<any>(null);
  const [loadingPowerRankings, setLoadingPowerRankings] = useState(false);

  // Hot Players
  const [showHotPlayers, setShowHotPlayers] = useState(false);

  // Season Awards
  const [showSeasonAwards, setShowSeasonAwards] = useState(false);

  // Tactical DNA
  const [showTacticalDNA, setShowTacticalDNA] = useState(false);

  // Player Comparison (side-by-side)
  const [showPlayerCompare, setShowPlayerCompare] = useState(false);
  const [comparePlayer1, setComparePlayer1] = useState<string>('');
  const [comparePlayer2, setComparePlayer2] = useState<string>('');

  // Season Race
  const [showSeasonRace, setShowSeasonRace] = useState(false);
  const [seasonRaceData, setSeasonRaceData] = useState<any[]>([]);
  const [loadingSeasonRace, setLoadingSeasonRace] = useState(false);

  // Season Comparison
  const [showSeasonComparison, setShowSeasonComparison] = useState(false);
  const [comparisonSeasonIds, setComparisonSeasonIds] = useState<number[]>([]);
  const [seasonComparisonData, setSeasonComparisonData] = useState<any>(null);
  const [loadingComparison, setLoadingComparison] = useState(false);

  // Achievements
  const [showAchievements, setShowAchievements] = useState(false);
  const [achievementsData, setAchievementsData] = useState<any>(null);
  const [loadingAchievements, setLoadingAchievements] = useState(false);

  // Scout Report
  const [showScoutReport, setShowScoutReport] = useState(false);
  const [scoutReportData, setScoutReportData] = useState<any>(null);
  const [scoutReportOpponent, setScoutReportOpponent] = useState('');
  const [loadingScoutReport, setLoadingScoutReport] = useState(false);

  // Export & Share
  const [showExportModal, setShowExportModal] = useState(false);

  // Google Drive
  const [showGoogleDriveModal, setShowGoogleDriveModal] = useState(false);

  // Goal Partnerships (Option 7)
  const [showGoalPartnerships, setShowGoalPartnerships] = useState(false);
  const [goalPartnershipsData, setGoalPartnershipsData] = useState<any>(null);

  // Cross-season player comparison (Option 9)
  const [showPlayerComparison, setShowPlayerComparison] = useState(false);
  const [playerComparisonData, setPlayerComparisonData] = useState<any>(null);
  const [playerComparisonName, setPlayerComparisonName] = useState('');

  // Rival Team Tracker
  const [rivalsData, setRivalsData] = useState<any>(null);
  const [expandedRival, setExpandedRival] = useState<string | null>(null);

  // Clutch Players
  const [clutchData, setClutchData] = useState<any>(null);
  const [clutchTab, setClutchTab] = useState<'overview' | 'late' | 'winning' | 'bigGame'>('overview');
  const [expandedClutchPlayer, setExpandedClutchPlayer] = useState<string | null>(null);

  // Competition Analysis Modal
  const [showCompetitionAnalysis, setShowCompetitionAnalysis] = useState(false);

  // Dark/Light theme (Option 18)
  const [isDarkMode, setIsDarkMode] = useState(true);

  // Custom background color
  const [customBgColor, setCustomBgColor] = useState<string | null>(() => {
    try { return localStorage.getItem('fm-custom-bg-color'); } catch { return null; }
  });
  const [showBgPicker, setShowBgPicker] = useState(false);

  // Show All toggles for top-list sections
  const [showAllRivals, setShowAllRivals] = useState(false);
  const [showAllHomeRivals, setShowAllHomeRivals] = useState(false);
  const [showAllClutchHome, setShowAllClutchHome] = useState(false);
  const [showAllClutchSeason, setShowAllClutchSeason] = useState(false);
  const [showAllPartnerships, setShowAllPartnerships] = useState(false);
  const [homePartnershipsData, setHomePartnershipsData] = useState<any>(null);
  const [showAllHomePartnerships, setShowAllHomePartnerships] = useState(false);

  // Home page expand/sort states
  const [showAllHomeScorers, setShowAllHomeScorers] = useState(false);
  const [showAllHomeAssisters, setShowAllHomeAssisters] = useState(false);
  const [showAllHomeRated, setShowAllHomeRated] = useState(false);
  const [showAllHomeApps, setShowAllHomeApps] = useState(false);
  const [homeScorerSort, setHomeScorerSort] = useState<'goals' | 'assists' | 'matches' | 'avgRating'>('goals');
  const [homeAssisterSort, setHomeAssisterSort] = useState<'assists' | 'goals' | 'matches' | 'avgRating'>('assists');
  const [homeRatedSort, setHomeRatedSort] = useState<'avgRating' | 'goals' | 'assists' | 'matches'>('avgRating');
  const [homeAppsSort, setHomeAppsSort] = useState<'matches' | 'goals' | 'assists' | 'avgRating'>('matches');

  // Section layout reorder
  const DEFAULT_SECTION_ORDER = ['section-totals', 'section-last-match', 'section-matches', 'section-advanced-stats', 'section-top-scorers', 'section-contributions', 'section-position-charts', 'section-streaks', 'section-ratings', 'section-momentum-form', 'section-home-away', 'section-home-away-detail', 'section-goals-timing', 'section-partnerships', 'section-impact', 'section-perf-month', 'section-milestones', 'section-rival-manager', 'section-rival-teams', 'section-clutch-players', 'section-timeline', 'section-projection', 'section-team-profile', 'section-dominance', 'section-half-season', 'section-appearances', 'section-upload'];
  const [sectionOrder, setSectionOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('fm-section-order');
      if (saved) {
        const parsed = JSON.parse(saved);
        // Merge: keep saved order but add any new sections that may have been added
        const allSections = new Set(DEFAULT_SECTION_ORDER);
        const validSaved = parsed.filter((s: string) => allSections.has(s));
        const missing = DEFAULT_SECTION_ORDER.filter(s => !validSaved.includes(s));
        return [...validSaved, ...missing];
      }
    } catch {}
    return DEFAULT_SECTION_ORDER;
  });
  const [isEditingLayout, setIsEditingLayout] = useState(false);

  // Home page section order
  const DEFAULT_HOME_ORDER = ['home-record', 'home-advanced', 'home-trophies', 'home-streaks', 'home-competitions', 'home-top-players', 'home-appearances', 'home-seasons', 'home-rivals', 'home-clutch', 'home-partnerships'];
  const HOME_SECTION_LABELS: Record<string, string> = {
    'home-record': 'Overall Record',
    'home-advanced': 'Advanced Stats',
    'home-trophies': 'Trophies',
    'home-streaks': 'All-Time Streaks',
    'home-competitions': 'By Competition',
    'home-top-players': 'Top Players',
    'home-appearances': 'Appearances',
    'home-seasons': 'Season by Season',
    'home-rivals': 'Rival Teams',
    'home-clutch': 'Clutch Players',
    'home-partnerships': 'Goal Partnerships',
  };
  const [homeSectionOrder, setHomeSectionOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('fm-home-section-order');
      if (saved) {
        const parsed = JSON.parse(saved);
        const allSections = new Set(DEFAULT_HOME_ORDER);
        const validSaved = parsed.filter((s: string) => allSections.has(s));
        const missing = DEFAULT_HOME_ORDER.filter(s => !validSaved.includes(s));
        return [...validSaved, ...missing];
      }
    } catch {}
    return DEFAULT_HOME_ORDER;
  });
  const saveHomeSectionOrder = (order: string[]) => {
    setHomeSectionOrder(order);
    localStorage.setItem('fm-home-section-order', JSON.stringify(order));
    fetch('/api/preferences/home-section-order', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: JSON.stringify(order) })
    }).catch(() => {});
  };
  const homeSectionStyle = (id: string): React.CSSProperties => ({ order: homeSectionOrder.indexOf(id) });

  // What If simulator (Option 15)
  const [showWhatIf, setShowWhatIf] = useState(false);
  const [whatIfChanges, setWhatIfChanges] = useState<Record<number, 'W' | 'D' | 'L' | null>>({});

  const theme = getTeamTheme(selectedSeason?.team_name || teamOverviewData?.teamName, selectedSeason?.team_color);

  // Chart theming based on light/dark mode
  const chartGrid = isDarkMode ? '#1e1e30' : '#e5e7eb';
  const chartTooltipStyle = isDarkMode
    ? { backgroundColor: '#1a1a2e', border: '1px solid #374151', borderRadius: '8px', color: '#f3f4f6' }
    : { backgroundColor: '#ffffff', border: '1px solid #d1d5db', borderRadius: '8px', color: '#111827' };
  const chartAxisFill = isDarkMode ? '#6b7280' : '#4b5563';

  const SECTION_LABELS: Record<string, string> = {
    'section-totals': 'Season Totals',
    'section-last-match': 'Last Match',
    'section-matches': 'Matches',
    'section-advanced-stats': 'Advanced Stats',
    'section-top-scorers': 'Top Scorers & Assisters',
    'section-contributions': 'Goal Contributions',
    'section-position-charts': 'Goals by Position',
    'section-streaks': 'Active Streaks',
    'section-ratings': 'Player Ratings',
    'section-momentum-form': 'Momentum / Form',
    'section-home-away': 'Home vs Away',
    'section-home-away-detail': 'Home / Away Details',
    'section-goals-timing': 'Goals by Time',
    'section-partnerships': 'Goal Partnerships',
    'section-impact': 'Impact Score',
    'section-perf-month': 'Performance by Month',
    'section-milestones': 'Season Milestones',
    'section-rival-manager': 'Rival Manager',
    'section-rival-teams': 'Rival Teams',
    'section-clutch-players': 'Clutch Players',
    'section-timeline': 'Season Timeline',
    'section-projection': 'League Projection',
    'section-team-profile': 'Team Profile',
    'section-dominance': 'Dominance Index',
    'section-half-season': 'Half-Season Comparison',
    'section-appearances': 'Appearances',
    'section-upload': 'Upload Stats',
  };

  const saveSectionOrder = (order: string[]) => {
    setSectionOrder(order);
    localStorage.setItem('fm-section-order', JSON.stringify(order));
    // Persist to server for cross-device sync
    fetch('/api/preferences/section-order', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order }),
    }).catch(() => {});
  };

  const moveSectionInOrder = (sectionId: string, direction: -1 | 1) => {
    const idx = sectionOrder.indexOf(sectionId);
    const targetIdx = idx + direction;
    if (targetIdx >= 0 && targetIdx < sectionOrder.length) {
      const newOrder = [...sectionOrder];
      [newOrder[idx], newOrder[targetIdx]] = [newOrder[targetIdx], newOrder[idx]];
      saveSectionOrder(newOrder);
    }
  };

  const resetSectionOrder = () => {
    saveSectionOrder([...DEFAULT_SECTION_ORDER]);
  };

  const competitions = (() => {
    // Only show competitions that have actual matches in the current season
    const matchCompetitions = new Set<string>(matches.map(m => m.competition).filter(Boolean) as string[]);
    // Also include competitions from seasonCompetitions (defined for this season)
    for (const sc of seasonCompetitions) {
      matchCompetitions.add(sc.competition);
    }
    // Order: known competitions first (in their defined order), then custom ones
    const ordered = KNOWN_COMPETITIONS.filter(c => matchCompetitions.has(c));
    for (const c of matchCompetitions) {
      if (!ordered.includes(c)) ordered.push(c);
    }
    return ['All', ...ordered];
  })();

  useEffect(() => {
    fetchSeasons();
    fetch('/api/version').then(r => r.json()).then(d => setAppVersion(d.version)).catch(() => {});
    // Load section order from server for cross-device sync
    fetch('/api/preferences/section-order').then(r => r.json()).then(data => {
      if (data.order && Array.isArray(data.order)) {
        const allSections = new Set(DEFAULT_SECTION_ORDER);
        const validSaved = data.order.filter((s: string) => allSections.has(s));
        const missing = DEFAULT_SECTION_ORDER.filter(s => !validSaved.includes(s));
        const merged = [...validSaved, ...missing];
        setSectionOrder(merged);
        localStorage.setItem('fm-section-order', JSON.stringify(merged));
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (selectedSeason) {
      fetchSeasonStats(selectedSeason.id, selectedCompetition);
    }
  }, [selectedSeason, selectedCompetition]);

  const fetchSeasons = async (retries = 3) => {
    try {
      const res = await fetch('/api/seasons');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error('Invalid response');
      setSeasons(data);
      // Also refresh the match-count anomaly list whenever seasons reload
      fetchMatchCountAnomalies();
      // Don't auto-select a season - show team home page
      if (data.length > 0 && !selectedSeason && !teamOverviewData) {
        // Auto-fetch team overview for the first team
        const teamName = data[0].team_name;
        if (teamName) {
          setLoadingTeamOverview(true);
          try {
            const overviewRes = await fetch(`/api/teams/${encodeURIComponent(teamName)}/overview`);
            const overviewData = await overviewRes.json();
            if (!overviewData.error) {
              setTeamOverviewData(overviewData);
              // Also fetch rivals and clutch data for team home page
              fetch(`/api/teams/${encodeURIComponent(teamName)}/rivals`).then(r => r.json()).then(d => setRivalsData(d)).catch(() => {});
              fetch(`/api/teams/${encodeURIComponent(teamName)}/clutch-players`).then(r => r.json()).then(d => setClutchData(d)).catch(() => {});
              fetch(`/api/teams/${encodeURIComponent(teamName)}/goal-partnerships`).then(r => r.json()).then(d => setHomePartnershipsData(d)).catch(() => {});
              fetchHallOfFame(teamName);
            }
          } catch (e) {
            console.error('Failed to fetch team overview:', e);
          } finally {
            setLoadingTeamOverview(false);
          }
        }
      }
    } catch (error) {
      console.error('Failed to fetch seasons:', error);
      // Retry if server might not be ready yet (common in Electron startup)
      if (retries > 0) {
        console.log(`Retrying fetchSeasons in 1s (${retries} retries left)...`);
        setTimeout(() => fetchSeasons(retries - 1), 1000);
      }
    }
  };

  const fetchMatchCountAnomalies = async () => {
    try {
      const res = await fetch('/api/admin/match-count-anomalies');
      if (!res.ok) return;
      const data = await res.json();
      setMatchCountAnomalies(Array.isArray(data?.anomalies) ? data.anomalies : []);
    } catch (error) {
      console.error('Failed to fetch match count anomalies:', error);
    }
  };

  const fetchSeasonStats = async (seasonId: number, competition: string = 'All') => {
    try {
      const res = await fetch(`/api/seasons/${seasonId}/stats?competition=${encodeURIComponent(competition)}`);
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.error(`Failed to fetch stats (HTTP ${res.status}):`, errText);
        return;
      }
      const data = await res.json();
      setTeamStats(data.teamStats);
      setPlayerStats(data.playerStats);
      setStreaks(data.streaks);
      setLastMatch(data.lastMatch);
      setMatches(data.matches || []);
      setShowAllMatches(false);
      setGoalTiming(data.goalTiming || null);
      setGoalTimingDetails(data.goalTimingDetails || null);
      setSelectedGoalPeriod(null);
      setHasGoalTimingData(data.hasGoalTimingData || false);
      setPlayerCardsByCompetition(data.playerCardsByCompetition || {});
      setSeasonCompetitions(data.seasonCompetitions || []);
      setSeasonTrophies(data.seasonTrophies || []);
      // Auto-fetch goal partnerships and clutch players
      try {
        const compParam = competition !== 'All' ? `?competition=${encodeURIComponent(competition)}` : '';
        const gpRes = await fetch(`/api/seasons/${seasonId}/goal-partnerships${compParam}`);
        const gpData = await gpRes.json();
        setGoalPartnershipsData(gpData);
      } catch (_) {}
      // Fetch clutch players for this season
      fetchClutchPlayers({ seasonId, competition });
    } catch (error) {
      console.error('Failed to fetch stats:', error);
    }
  };

  // Fetch manager stats and season managers
  const fetchManagerData = async (managerName: string) => {
    try {
      const res = await fetch(`/api/managers/${encodeURIComponent(managerName)}`);
      const data = await res.json();
      setManagerData(data);
    } catch (e) {
      console.error('Failed to fetch manager data:', e);
    }
  };

  const fetchSeasonManagers = async (seasonId: number, competition: string = 'All') => {
    try {
      const res = await fetch(`/api/seasons/${seasonId}/managers?competition=${encodeURIComponent(competition)}`);
      const data = await res.json();
      setSeasonManagers(data);
    } catch (e) {
      console.error('Failed to fetch season managers:', e);
    }
  };

  useEffect(() => {
    if (selectedSeason) {
      fetchSeasonManagers(selectedSeason.id, selectedCompetition);
    }
  }, [selectedSeason, selectedCompetition]);

  useEffect(() => {
    if (selectedManager) {
      fetchManagerData(selectedManager);
    }
  }, [selectedManager]);

  const syncFromCloud = async () => {
    setIsSyncing(true);
    try {
      const res = await fetch('/api/sync/pull', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sync failed');
      // Refresh all frontend data
      await fetchSeasons();
      if (selectedSeason) {
        await fetchSeasonStats(selectedSeason.id, selectedCompetition);
        await fetchSeasonManagers(selectedSeason.id, selectedCompetition);
      } else if (teamOverviewData) {
        await fetchTeamOverview();
      }
      setNotificationModal({ title: 'Synced', message: `Sync complete! ${data.matches} matches, ${data.players} players`, type: 'success' });
    } catch (err: any) {
      setNotificationModal({ title: 'Sync Error', message: err.message || 'Sync failed', type: 'error' });
    } finally {
      setIsSyncing(false);
    }
  };

  const pushToCloud = async () => {
    setIsSyncing(true);
    try {
      const res = await fetch('/api/sync/push', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Push failed');
      setNotificationModal({ title: 'Uploaded', message: `Pushed to cloud: ${data.seasons} seasons, ${data.matches} matches, ${data.goals} goal events`, type: 'success' });
    } catch (err: any) {
      setNotificationModal({ title: 'Push Error', message: err.message || 'Push failed', type: 'error' });
    } finally {
      setIsSyncing(false);
    }
  };

  // Scroll position tracking for floating scroll arrow
  useEffect(() => {
    const handleScroll = () => {
      const scrollTop = window.scrollY;
      const windowHeight = window.innerHeight;
      const docHeight = document.documentElement.scrollHeight;
      setIsNearBottom(scrollTop + windowHeight >= docHeight - 200);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleCreateSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSeasonName.trim()) {
      setNotificationModal({ title: 'Missing Name', message: 'Please enter a season name', type: 'warning' });
      return;
    }

    const effectiveTeam = (newSeasonTeam && newSeasonTeam !== '__custom') ? newSeasonTeam : null;
    try {
      const res = await fetch('/api/seasons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${newSeasonName} Season`,
          team_name: effectiveTeam,
          team_color: (effectiveTeam && !TEAM_THEMES[effectiveTeam]) ? newSeasonColor : null,
        }),
      });
      
      const responseText = await res.text();
      let responseData;
      try {
        responseData = JSON.parse(responseText);
      } catch (e) {
        console.error('Failed to parse response:', responseText);
        throw new Error(`Server error: ${res.status}. Response: ${responseText.substring(0, 50)}...`);
      }

      if (!res.ok) {
        throw new Error(responseData.error || `Server error: ${res.status}`);
      }
      
      setSeasons([responseData, ...seasons]);

      // Save competitions BEFORE setting selectedSeason, because the useEffect
      // triggered by setSelectedSeason calls fetchSeasonStats which reads competitions
      if (newSeasonCompetitions.length > 0) {
        try {
          await fetch(`/api/seasons/${responseData.id}/competitions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ competitions: newSeasonCompetitions }),
          });
        } catch (e) {
          console.error('Failed to save competitions:', e);
        }
      }

      setSelectedSeason(responseData);

      setNewSeasonName('');
      setNewSeasonCountry('');
      setNewSeasonTeam('');
      setNewSeasonCompetitions([]);
      setNewCustomCompetition('');
      setIsCreatingSeason(false);
    } catch (error: any) {
      console.error('Failed to create season:', error);
      setNotificationModal({ title: 'Error', message: `Failed to create season: ${error.message || 'Please try again.'}`, type: 'error' });
    }
  };

  const handleSaveCompetitions = async (comps: string[]) => {
    if (!selectedSeason) return;
    try {
      const res = await fetch(`/api/seasons/${selectedSeason.id}/competitions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ competitions: comps }),
      });
      const data = await res.json();
      setSeasonCompetitions(data);
      setShowCompetitionSetup(false);
    } catch (e) {
      console.error('Failed to save competitions:', e);
    }
  };

  const handleSaveTrophy = async () => {
    if (!selectedSeason || !trophyCompetition || !trophyResult) return;
    try {
      const res = await fetch(`/api/seasons/${selectedSeason.id}/trophies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ competition: trophyCompetition, result: trophyResult, details: trophyDetails || null }),
      });
      const data = await res.json();
      if (!res.ok) {
        console.error('Failed to save trophy:', data.error);
        return;
      }
      if (Array.isArray(data)) {
        setSeasonTrophies(data);
      }
      setShowTrophyForm(false);
      setTrophyCompetition('');
      setTrophyResult('');
      setTrophyDetails('');
    } catch (e) {
      console.error('Failed to save trophy:', e);
    }
  };

  const handleDeleteTrophy = async (trophyId: number, seasonIdOverride?: number) => {
    const sId = seasonIdOverride || selectedSeason?.id;
    if (!sId) return;
    try {
      const res = await fetch(`/api/seasons/${sId}/trophies/${trophyId}`, { method: 'DELETE' });
      const data = await res.json();
      setSeasonTrophies(prev => prev.filter(t => t.id !== trophyId));
      // Refresh team overview if on main page
      if (!selectedSeason && teamOverviewData) fetchTeamOverview();
      // Show undo toast
      if (data.deletedTrophy) {
        const t = data.deletedTrophy;
        showUndoToast(
          `Trophy "${t.competition}" deleted`,
          async () => {
            try {
              const restoreRes = await fetch('/api/trophies/restore', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ trophy: t }),
              });
              if (restoreRes.ok) {
                if (selectedSeason) {
                  const tRes = await fetch(`/api/seasons/${selectedSeason.id}/trophies`);
                  setSeasonTrophies(await tRes.json());
                }
                if (teamOverviewData) fetchTeamOverview();
              }
            } catch (e) {
              console.error('Failed to restore trophy:', e);
            }
          }
        );
      }
    } catch (e) {
      console.error('Failed to delete trophy:', e);
    }
  };

  const handleUpdateTrophy = async (trophyId: number, seasonId: number, result: string, details: string) => {
    try {
      const res = await fetch(`/api/seasons/${seasonId}/trophies/${trophyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ result, details }),
      });
      if (res.ok) {
        setEditingTrophy(null);
        if (selectedSeason) {
          const tRes = await fetch(`/api/seasons/${selectedSeason.id}/trophies`);
          setSeasonTrophies(await tRes.json());
        }
        if (teamOverviewData) fetchTeamOverview();
      }
    } catch (e) {
      console.error('Failed to update trophy:', e);
    }
  };

  const handleAddStandaloneTrophy = async () => {
    if (!standaloneTrophyCompetition || !standaloneTrophyResult) return;
    if (!standaloneTrophySeasonId && !standaloneTrophyLabel.trim()) return;
    try {
      const res = await fetch('/api/trophies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seasonId: standaloneTrophySeasonId || null,
          seasonLabel: standaloneTrophyLabel.trim() || null,
          competition: standaloneTrophyCompetition,
          result: standaloneTrophyResult,
          details: standaloneTrophyDetails || null,
        }),
      });
      if (res.ok) {
        setShowStandaloneTrophyForm(false);
        setStandaloneTrophySeasonId(null);
        setStandaloneTrophyLabel('');
        setStandaloneTrophyCompetition('');
        setStandaloneTrophyResult('');
        setStandaloneTrophyDetails('');
        if (teamOverviewData) fetchTeamOverview();
      }
    } catch (e) {
      console.error('Failed to add standalone trophy:', e);
    }
  };

  const fetchSeasonSummary = async () => {
    if (!selectedSeason) return;
    try {
      const res = await fetch(`/api/seasons/${selectedSeason.id}/summary`);
      const data = await res.json();
      setSeasonSummaryData(data);
      setShowSeasonSummary(true);
    } catch (e) {
      console.error('Failed to fetch season summary:', e);
    }
  };

  const fetchOpponentH2H = async (opponent: string) => {
    const teamName = selectedSeason?.team_name || teamOverviewData?.teamName;
    if (!teamName) return;
    setSelectedOpponent(opponent);
    setLoadingH2H(true);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(teamName)}/opponents/${encodeURIComponent(opponent)}`);
      const data = await res.json();
      setOpponentH2HData(data);
    } catch (e) {
      console.error('Failed to fetch H2H data:', e);
    } finally {
      setLoadingH2H(false);
    }
  };

  const fetchHallOfFame = async (teamNameOverride?: string) => {
    const tn = teamNameOverride || hallOfFameData?.teamName || selectedSeason?.team_name || teamOverviewData?.teamName;
    if (!tn) return;
    setLoadingHallOfFame(true);
    try {
      const res = await fetch(`/api/hall-of-fame/${encodeURIComponent(tn)}`);
      const data = await res.json();
      if (!data.error) setHallOfFameData(data);
    } catch (e) { console.error('Failed to fetch hall of fame:', e); }
    finally { setLoadingHallOfFame(false); }
  };

  const editHofPlayer = (rawEntry: any, fallback: { name: string; category: string; goals?: number; apps?: number; shirtNumber?: number; detail?: string }) => {
    const playerName = rawEntry?.player_name || fallback.name;
    const teamName = hallOfFameData?.teamName || teamOverviewData?.teamName;
    // Get FM stats for this player
    const fmStats = hallOfFameData?.fmPlayerStats?.[playerName] || { goals: 0, assists: 0, matches: 0 };
    // Get all DB entries for this player to find real-world stats across categories
    const allDbEntries = hallOfFameData?.rawEntries?.filter((e: any) => e.player_name === playerName) || [];
    const scorerEntry = allDbEntries.find((e: any) => e.category === 'top_scorer');
    const appsEntry = allDbEntries.find((e: any) => e.category === 'most_appearances');
    const assistEntry = allDbEntries.find((e: any) => e.category === 'top_assister');
    // Lookup position + shirt + retired from ALL available data sources
    const hofPlayer = hallOfFameData?.allPlayers?.find((p: any) => p.name === playerName);
    const overviewPlayer = teamOverviewData?.topPlayers?.find((p: any) => p.name === playerName);
    const shirtNum = rawEntry?.shirt_number ?? allDbEntries.find((e: any) => e.shirt_number != null)?.shirt_number ?? hofPlayer?.shirtNumber ?? overviewPlayer?.shirtNumber ?? fallback.shirtNumber ?? null;
    const position = hofPlayer?.position || overviewPlayer?.position || hallOfFameData?.playerPositionMap?.[playerName] || null;
    const retired = hofPlayer?.retired || hallOfFameData?.playerRetiredMap?.[playerName] || false;
    setHofPlayerMatches(null);
    setHofSplitMode(false); setHofSplitSelected(new Set()); setHofSplitNewName('');
    setEditingHofEntry({
      player_name: playerName,
      _original_name: playerName, // Track for rename detection
      team_name: teamName,
      shirt_number: shirtNum,
      position: position,
      retired: retired,
      detail: rawEntry?.detail || fallback.detail || '',
      category: rawEntry?.category || fallback.category,
      // FM stats (read-only)
      fm_goals: fmStats.goals,
      fm_assists: fmStats.assists,
      fm_apps: fmStats.matches,
      // Real-world additions (editable) — from DB entries
      rw_goals: scorerEntry?.numeric_value || 0,
      rw_assists: assistEntry?.numeric_value || 0,
      rw_apps: appsEntry?.numeric_value || 0,
      // DB entry IDs for updating
      _scorer_id: scorerEntry?.id || null,
      _apps_id: appsEntry?.id || null,
      _assist_id: assistEntry?.id || null,
      // Whether this player is a legend
      _is_legend: !!allDbEntries.find((e: any) => e.category === 'legend'),
      _legend_id: allDbEntries.find((e: any) => e.category === 'legend')?.id || null,
    });
  };

  const fetchTeamOverview = async (teamNameOverride?: string, competition?: string) => {
    const teamName = teamNameOverride || selectedSeason?.team_name || teamOverviewData?.teamName;
    if (!teamName) return;
    setLoadingTeamOverview(true);
    try {
      const compParam = competition && competition !== 'All' ? `?competition=${encodeURIComponent(competition)}` : '';
      const res = await fetch(`/api/teams/${encodeURIComponent(teamName)}/overview${compParam}`);
      const data = await res.json();
      if (data.error) {
        console.error('Team overview API error:', data.error);
        setTeamOverviewData(null);
      } else {
        setTeamOverviewData(data);
      }
    } catch (e) {
      console.error('Failed to fetch team overview:', e);
      setTeamOverviewData(null);
    } finally {
      setLoadingTeamOverview(false);
    }
  };

  // Fetch Rival Teams (cross-season)
  const fetchRivals = async (teamNameOverride?: string) => {
    const tn = teamNameOverride || selectedSeason?.team_name || teamOverviewData?.teamName;
    if (!tn) return;
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(tn)}/rivals`);
      const data = await res.json();
      setRivalsData(data);
    } catch (e) { console.error('Failed to fetch rivals:', e); }
  };

  // Fetch Clutch Players
  const fetchClutchPlayers = async (opts?: { seasonId?: number; competition?: string; teamNameOverride?: string }) => {
    const tn = opts?.teamNameOverride || selectedSeason?.team_name || teamOverviewData?.teamName;
    if (!tn) return;
    try {
      const params = new URLSearchParams();
      if (opts?.seasonId) params.set('seasonId', String(opts.seasonId));
      if (opts?.competition && opts.competition !== 'All') params.set('competition', opts.competition);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(`/api/teams/${encodeURIComponent(tn)}/clutch-players${qs}`);
      const data = await res.json();
      setClutchData(data);
    } catch (e) { console.error('Failed to fetch clutch players:', e); }
  };

  // Fetch Power Rankings
  const fetchPowerRankings = async () => {
    if (!selectedSeason) return;
    setLoadingPowerRankings(true);
    try {
      const res = await fetch(`/api/seasons/${selectedSeason.id}/power-rankings`);
      const data = await res.json();
      setPowerRankingsData(data);
    } catch (e) { console.error('Failed to fetch power rankings:', e); }
    finally { setLoadingPowerRankings(false); }
  };

  // Fetch Season Comparison
  const fetchSeasonComparison = async (ids: number[]) => {
    if (ids.length < 2) return;
    setLoadingComparison(true);
    try {
      const res = await fetch(`/api/seasons/compare?ids=${ids.join(',')}`);
      const data = await res.json();
      setSeasonComparisonData(data);
    } catch (e) { console.error('Failed to fetch season comparison:', e); }
    finally { setLoadingComparison(false); }
  };

  // Fetch Goal Partnerships
  const fetchGoalPartnerships = async () => {
    if (!selectedSeason) return;
    try {
      const compParam = selectedCompetition !== 'All' ? `?competition=${encodeURIComponent(selectedCompetition)}` : '';
      const res = await fetch(`/api/seasons/${selectedSeason.id}/goal-partnerships${compParam}`);
      const data = await res.json();
      setGoalPartnershipsData(data);
    } catch (e) { console.error('Failed to fetch goal partnerships:', e); }
  };

  // Fetch Cross-Season Player Comparison
  const fetchPlayerComparison = async (playerName: string) => {
    try {
      const res = await fetch(`/api/players/${encodeURIComponent(playerName)}/seasons`);
      const data = await res.json();
      setPlayerComparisonData(data);
      setPlayerComparisonName(playerName);
      setShowPlayerComparison(true);
    } catch (e) { console.error('Failed to fetch player comparison:', e); }
  };

  // Fetch Achievements
  const fetchAchievements = async () => {
    if (!selectedSeason) return;
    setLoadingAchievements(true);
    try {
      const res = await fetch(`/api/seasons/${selectedSeason.id}/achievements`);
      const data = await res.json();
      setAchievementsData(data);
    } catch (e) { console.error('Failed to fetch achievements:', e); }
    finally { setLoadingAchievements(false); }
  };

  // Fetch Season Race data (compare form across seasons)
  const fetchSeasonRace = async () => {
    if (!selectedSeason || seasons.length < 1) return;
    setLoadingSeasonRace(true);
    try {
      const raceData: any[] = [];
      for (const season of seasons) {
        const res = await fetch(`/api/seasons/${season.id}/stats`);
        const data = await res.json();
        if (data.matches && data.matches.length > 0) {
          const sortedM = [...data.matches].sort((a: any, b: any) => new Date(a.match_date).getTime() - new Date(b.match_date).getTime());
          let cumForm = 0;
          const points = sortedM.map((m: any, idx: number) => {
            if (m.goals_for > m.goals_against) cumForm += 1;
            else if (m.goals_for < m.goals_against) cumForm -= 1;
            return { matchday: idx + 1, form: cumForm };
          });
          raceData.push({ seasonId: season.id, seasonName: season.name, points });
        }
      }
      setSeasonRaceData(raceData);
    } catch (e) { console.error('Failed to fetch season race:', e); }
    finally { setLoadingSeasonRace(false); }
  };

  // Fetch Scout Report
  const fetchScoutReport = async (opponent: string) => {
    const teamName = selectedSeason?.team_name;
    if (!teamName || !opponent) return;
    setLoadingScoutReport(true);
    try {
      const res = await fetch(`/api/scout-report?teamName=${encodeURIComponent(teamName)}&opponent=${encodeURIComponent(opponent)}`);
      const data = await res.json();
      setScoutReportData(data);
    } catch (e) { console.error('Failed to fetch scout report:', e); }
    finally { setLoadingScoutReport(false); }
  };

  // Export season stats as image
  const exportAsImage = async (elementId: string, filename: string) => {
    const element = document.getElementById(elementId);
    if (!element) return;
    try {
      // Use html2canvas-like approach with SVG foreignObject
      const canvas = document.createElement('canvas');
      const rect = element.getBoundingClientRect();
      canvas.width = rect.width * 2;
      canvas.height = rect.height * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Create SVG from DOM
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${rect.width * 2}" height="${rect.height * 2}">
        <foreignObject width="100%" height="100%" style="transform: scale(2);">
          <div xmlns="http://www.w3.org/1999/xhtml">${element.outerHTML}</div>
        </foreignObject>
      </svg>`;

      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = `${filename}.svg`;
      link.href = url;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) { console.error('Export failed:', e); }
  };

  // Export stats as JSON
  const exportSeasonJSON = () => {
    if (!selectedSeason || !teamStats) return;
    const data = {
      season: selectedSeason.name,
      team: selectedSeason.team_name,
      teamStats,
      playerStats: playerStats.map(p => ({
        name: p.name, position: p.position, goals: p.goals, assists: p.assists,
        matches: p.matches_played, avgRating: p.avg_rating,
      })),
      matches: matches.map(m => ({
        opponent: m.opponent, competition: m.competition, date: m.match_date,
        score: `${m.goals_for}-${m.goals_against}`, venue: m.venue,
      })),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `${selectedSeason.name}_stats.json`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Export stats as CSV
  const exportSeasonCSV = () => {
    if (!selectedSeason || matches.length === 0) return;
    const headers = ['Date', 'Opponent', 'Competition', 'Goals For', 'Goals Against', 'Venue', 'Possession', 'xG', 'Shots', 'Shots on Target', 'Pass Accuracy'];
    const rows = matches.map(m => [
      m.match_date || '', m.opponent, m.competition, m.goals_for, m.goals_against,
      m.venue || 'home', m.possession, m.xg, m.total_shots || 0, m.shots_on_target || 0, m.pass_accuracy || 0,
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `${selectedSeason.name}_matches.csv`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  const startUploadProgress = useCallback(() => {
    setUploadProgress(0);
    if (uploadProgressRef.current) clearInterval(uploadProgressRef.current);
    let progress = 0;
    uploadProgressRef.current = setInterval(() => {
      // Slow down as we approach 90% — never reach 100% until done
      const remaining = 90 - progress;
      const increment = Math.max(0.3, remaining * 0.04);
      progress = Math.min(90, progress + increment);
      setUploadProgress(Math.round(progress));
    }, 300);
  }, []);

  const stopUploadProgress = useCallback((success: boolean) => {
    if (uploadProgressRef.current) {
      clearInterval(uploadProgressRef.current);
      uploadProgressRef.current = null;
    }
    if (success) {
      setUploadProgress(100);
      setTimeout(() => setUploadProgress(0), 1500);
    } else {
      setUploadProgress(0);
    }
  }, []);


  const handleUploadStats = async () => {
    if (!selectedSeason || (!uploadText.trim() && uploadImages.length === 0)) return;

    setIsUploading(true);
    setUploadError(null);
    startUploadProgress();
    try {
      const res = await fetch('/api/upload-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seasonId: selectedSeason.id,
          text: uploadText,
          images: uploadImages,
        }),
      });

      if (res.ok) {
        const result = await res.json();

        // Handle ambiguous player names — ask user to resolve via in-app modal
        if (result.needsResolution) {
          stopUploadProgress(false);
          setIsUploading(false);
          const queue = Object.entries(result.ambiguousNames as Record<string, string[]>).map(([name, options]) => ({ name, options }));
          // Show in-app resolution modal and wait for user input
          const resolutions = await new Promise<Record<string, string>>((resolve) => {
            setPlayerResolveModal({
              queue,
              currentIndex: 0,
              resolutions: {},
              selectedOption: queue[0]?.options[0] || '',
              onComplete: (final) => { setPlayerResolveModal(null); resolve(final); },
            });
          });
          // Re-submit with resolutions
          setIsUploading(true);
          startUploadProgress();
          const retryRes = await fetch('/api/upload-stats', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              seasonId: selectedSeason.id,
              text: uploadText,
              images: uploadImages,
              playerNameResolutions: resolutions,
            }),
          });
          if (retryRes.ok) {
            const retryResult = await retryRes.json();
            if (retryResult.needsResolution) {
              stopUploadProgress(false);
              setUploadError('Could not resolve all player names. Please try again.');
              setIsUploading(false);
              return;
            }
            // Continue with the result from retry
            Object.assign(result, retryResult);
          } else {
            stopUploadProgress(false);
            const errData = await retryRes.json();
            setUploadError(errData.error || 'Upload failed after resolution');
            setIsUploading(false);
            return;
          }
        }

        stopUploadProgress(true);
        setUploadText('');
        setUploadImages([]);
        setUploadError(null);

        // Build success message with match details
        const matchCount = result.matchesInserted || 1;
        const insertedMatches = result.insertedMatches || [];
        const duplicateMatches = result.duplicateMatches || [];
        let successMsg = matchCount === 1
          ? 'Data uploaded successfully!'
          : `${matchCount} matches uploaded successfully!`;

        if (insertedMatches.length > 0) {
          const matchDetails = insertedMatches.map((m: any) => `• ${m.opponent} ${m.score} (${m.competition})`).join('\n');
          successMsg += `\n\n${matchDetails}`;
        }

        if (duplicateMatches.length > 0) {
          const dupDetails = duplicateMatches.map((m: any) => `• ${m.opponent} ${m.score} (${m.match_date})`).join('\n');
          successMsg += `\n\n⚠️ Possible duplicate matches detected (same date & result):\n${dupDetails}\n\nIf these are duplicates, you can delete them from the matches list.`;
        }

        // Check for players without positions and alert the user
        const unpositioned = result.playersWithoutPosition || [];
        if (unpositioned.length > 0) {
          successMsg += `\n\n⚠️ The following players have no position assigned:\n${unpositioned.map((n: string) => `• ${n}`).join('\n')}\n\nClick on a player's name to open their card and set their position.`;
        }
        // Notify about skipped retired players
        const skippedRetired = result.skippedRetiredPlayers || [];
        if (skippedRetired.length > 0) {
          successMsg += `\n\n🔒 Skipped retired players (no data added):\n${skippedRetired.map((n: string) => `• ${n}`).join('\n')}`;
        }

        // Await data refresh before showing notification
        await fetchSeasonStats(selectedSeason.id, selectedCompetition);
        fetchSeasonManagers(selectedSeason.id, selectedCompetition);
        // Refresh anomaly badge — a new upload could have pushed a competition over its limit
        fetchMatchCountAnomalies();

        // Auto-scroll to top after successful upload
        window.scrollTo({ top: 0, behavior: 'smooth' });

        // Get total season match count (unfiltered) to decide whether to offer backup
        let totalSeasonMatches = 0;
        try {
          const allRes = await fetch(`/api/seasons/${selectedSeason.id}/stats?competition=All`);
          if (allRes.ok) {
            const allData = await allRes.json();
            totalSeasonMatches = (allData.matches || []).length;
          }
        } catch {}

        // Show in-app notification with match summary
        const hasDuplicates = duplicateMatches.length > 0;
        const hasUnpositioned = unpositioned.length > 0;
        if (totalSeasonMatches > 0 && totalSeasonMatches % 5 === 0) {
          setNotificationModal({
            title: hasDuplicates ? 'Upload Complete (Duplicates Detected)' : 'Upload Successful',
            message: successMsg + `\n\n${totalSeasonMatches} matches played. Download backup?`,
            type: hasDuplicates ? 'warning' : 'success',
            onConfirm: () => { handleExport(true); setNotificationModal(null); },
            confirmLabel: 'Download Backup',
            showCancel: true,
          });
        } else {
          setNotificationModal({
            title: hasDuplicates ? 'Upload Complete (Duplicates Detected)' : hasUnpositioned ? 'Upload Complete' : 'Upload Successful',
            message: successMsg,
            type: hasDuplicates ? 'warning' : 'success',
          });
        }
      } else {
        stopUploadProgress(false);
        const errorText = await res.text().catch(() => '');
        const isOverloaded = res.status === 529 || errorText.includes('overloaded');
        const errorMsg = isOverloaded
          ? 'Claude AI is currently overloaded. Please try again.'
          : `Failed to upload stats: ${errorText || 'Unknown error'}`;
        console.error('Failed to upload stats:', errorText);
        setUploadError(errorMsg);
      }
    } catch (error: any) {
      stopUploadProgress(false);
      console.error('Error uploading stats:', error);
      setUploadError(`Error uploading stats: ${error.message || 'Please try again.'}`);
    } finally {
      setIsUploading(false);
    }
  };

  const compressImageFile = (file: File): Promise<string> => {
    return new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const img = new window.Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 1600;
          const MAX_HEIGHT = 1600;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height *= MAX_WIDTH / width;
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width *= MAX_HEIGHT / height;
              height = MAX_HEIGHT;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', 0.8));
          } else {
            resolve(reader.result as string);
          }
        };
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    });
  };

  const processImageFiles = (files: File[]) => {
    const imageFiles = files.filter(f => f.type.startsWith('image/'));
    if (imageFiles.length === 0) return;
    const remainingSlots = 20 - uploadImages.length;
    if (remainingSlots <= 0) {
      setNotificationModal({ title: 'Upload Limit', message: 'You can only upload up to 20 images.', type: 'warning' });
      return;
    }
    const filesToProcess = imageFiles.slice(0, remainingSlots);
    Promise.all(filesToProcess.map(compressImageFile)).then(newImages => {
      setUploadImages(prev => [...prev, ...newImages]);
    });
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) as File[] : [];
    if (files.length > 0) processImageFiles(files);
  };

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const dragCounter = React.useRef(0);

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current++;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDraggingOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current--;
    if (dragCounter.current === 0) {
      setIsDraggingOver(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    dragCounter.current = 0;
    const files = Array.from(e.dataTransfer.files) as File[];
    if (files.length > 0) processImageFiles(files);
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData.items) as DataTransferItem[];
    const imageFiles = items
      .filter((item: DataTransferItem) => item.type.startsWith('image/'))
      .map((item: DataTransferItem) => item.getAsFile())
      .filter((f: File | null): f is File => f !== null);
    if (imageFiles.length > 0) {
      e.preventDefault();
      processImageFiles(imageFiles);
    }
  };

  const handleExport = async (silent = false) => {
    try {
      const res = await fetch('/api/export');
      if (!res.ok) { if (!silent) setNotificationModal({ title: 'Error', message: 'Failed to export data', type: 'error' }); return; }
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fm_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error exporting data:', error);
      if (!silent) setNotificationModal({ title: 'Error', message: 'Error exporting data', type: 'error' });
    }
  };

  const handleImport = async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data.seasons || !data.players) {
          setNotificationModal({ title: 'Error', message: 'Invalid backup file', type: 'error' });
          return;
        }
        const confirmMsg = `This will replace ALL existing data with the backup.\n\nBackup contains:\n- ${data.seasons?.length || 0} seasons\n- ${data.matches?.length || 0} matches\n- ${data.players?.length || 0} players\n\nContinue?`;
        setNotificationModal({
          title: 'Confirm Import',
          message: confirmMsg,
          type: 'warning',
          showCancel: true,
          confirmLabel: 'Import',
          onConfirm: async () => {
            setNotificationModal(null);
            try {
              const res = await fetch('/api/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
              });
              if (res.ok) {
                const result = await res.json();
                setNotificationModal({ title: 'Success', message: `Data restored successfully!\n${result.seasons} seasons, ${result.matches} matches`, type: 'success' });
                fetchSeasons();
              } else {
                const err = await res.json().catch(() => ({}));
                setNotificationModal({ title: 'Error', message: err.error || 'Failed to import data', type: 'error' });
              }
            } catch (importError) {
              console.error('Error importing data:', importError);
              setNotificationModal({ title: 'Error', message: 'Failed to import data', type: 'error' });
            }
          },
        });
      } catch (error) {
        console.error('Error importing data:', error);
        setNotificationModal({ title: 'Error', message: 'Error reading backup file', type: 'error' });
      }
    };
    input.click();
  };

  const fetchManagerSuggestions = async (opponent: string) => {
    try {
      const res = await fetch(`/api/manager-suggestions?opponent=${encodeURIComponent(opponent)}`);
      const data = await res.json();
      setManagerSuggestions(data);
    } catch (e) {
      console.error('Failed to fetch manager suggestions:', e);
    }
  };

  const handleBulkDeleteMatches = async () => {
    if (selectedMatchIds.size === 0) return;
    const matchCount = selectedMatchIds.size;
    const matchIdsToDelete = Array.from(selectedMatchIds);
    setNotificationModal({
      title: 'Confirm Delete',
      message: `Are you sure you want to delete ${matchCount} selected match${matchCount > 1 ? 'es' : ''}? This cannot be undone.`,
      type: 'warning',
      showCancel: true,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setNotificationModal(null);
        try {
          const res = await fetch('/api/matches/bulk-delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ matchIds: matchIdsToDelete }),
          });
          if (res.ok) {
            setBulkDeleteMode(false);
            setSelectedMatchIds(new Set());
            if (selectedSeason) {
              fetchSeasonStats(selectedSeason.id, selectedCompetition);
              fetchSeasonManagers(selectedSeason.id, selectedCompetition);
            }
            setNotificationModal({ title: 'Success', message: `${matchCount} match${matchCount > 1 ? 'es' : ''} deleted successfully.`, type: 'success' });
          } else {
            setNotificationModal({ title: 'Error', message: 'Failed to delete matches.', type: 'error' });
          }
        } catch (error) {
          console.error('Error bulk deleting matches:', error);
          setNotificationModal({ title: 'Error', message: 'Error deleting matches.', type: 'error' });
        }
      },
    });
  };

  const handleUpdateSeason = async (seasonName: string, teamName: string, teamColor: string) => {
    if (!selectedSeason) return;
    try {
      const res = await fetch(`/api/seasons/${selectedSeason.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: seasonName, team_name: teamName, team_color: teamColor }),
      });
      if (res.ok) {
        const updated = await res.json();
        setSelectedSeason({ ...selectedSeason, name: updated.name, team_name: updated.team_name, team_color: updated.team_color });
        setSeasons(prev => prev.map(s => s.id === selectedSeason.id ? { ...s, name: updated.name, team_name: updated.team_name, team_color: updated.team_color } : s));
        setShowSeasonSettings(false);
      } else {
        setNotificationModal({ title: 'Error', message: 'Failed to update season.', type: 'error' });
      }
    } catch (error) {
      console.error('Error updating season:', error);
      setNotificationModal({ title: 'Error', message: 'Error updating season.', type: 'error' });
    }
  };

  const handleDeleteData = async () => {
    if (!selectedSeason) return;

    const confirmMessage = selectedCompetition === 'All'
      ? `Are you sure you want to delete ALL matches for the season "${selectedSeason.name}"? This cannot be undone.`
      : `Are you sure you want to delete all matches for "${selectedCompetition}" in the season "${selectedSeason.name}"? This cannot be undone.`;

    setNotificationModal({
      title: 'Confirm Delete',
      message: confirmMessage,
      type: 'warning',
      showCancel: true,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setNotificationModal(null);
        try {
          const res = await fetch(`/api/seasons/${selectedSeason.id}/stats?competition=${encodeURIComponent(selectedCompetition)}`, {
            method: 'DELETE',
          });

          if (res.ok) {
            await fetchSeasonStats(selectedSeason.id, selectedCompetition);
            await fetchSeasonManagers(selectedSeason.id, selectedCompetition);
            setNotificationModal({ title: 'Success', message: 'Data deleted successfully.', type: 'success' });
          } else {
            console.error('Failed to delete data');
            setNotificationModal({ title: 'Error', message: 'Failed to delete data. Please try again.', type: 'error' });
          }
        } catch (error) {
          console.error('Error deleting data:', error);
          setNotificationModal({ title: 'Error', message: 'Error deleting data. Please try again.', type: 'error' });
        }
      },
    });
  };

  const handleDeleteSeason = async () => {
    if (!selectedSeason) return;
    setNotificationModal({
      title: 'Confirm Delete',
      message: `Are you sure you want to delete the entire season "${selectedSeason.name}" and all its data? This cannot be undone.`,
      type: 'warning',
      showCancel: true,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setNotificationModal(null);
        try {
          const res = await fetch(`/api/seasons/${selectedSeason.id}`, { method: 'DELETE' });
          if (res.ok) {
            const remaining = seasons.filter(s => s.id !== selectedSeason.id);
            setSeasons(remaining);
            setSelectedSeason(remaining.length > 0 ? remaining[0] : null);
            setMatches([]);
            setPlayerStats([]);
          } else {
            setNotificationModal({ title: 'Error', message: 'Failed to delete season. Please try again.', type: 'error' });
          }
        } catch (error) {
          console.error('Error deleting season:', error);
          setNotificationModal({ title: 'Error', message: 'Error deleting season. Please try again.', type: 'error' });
        }
      },
    });
  };

  const handleUpdateMatch = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e) e.preventDefault();
    if (!editingMatch) return;

    const scrollY = window.scrollY;
    try {
      const res = await fetch(`/api/matches/${editingMatch.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingMatch),
      });

      if (res.ok) {
        const data = await res.json();
        const savedMatchId = editingMatch.id;
        setEditingMatch(null);
        setViewingMatchId(savedMatchId);
        if (selectedSeason) {
          await fetchSeasonStats(selectedSeason.id, selectedCompetition);
          await fetchSeasonManagers(selectedSeason.id, selectedCompetition);
        }
        // Restore scroll position after re-render
        requestAnimationFrame(() => window.scrollTo(0, scrollY));

        // Show propagation notification if matches were auto-updated
        if (data.propagated && data.propagated.length > 0) {
          const lines = data.propagated.map((m: any) => {
            const date = m.match_date || 'No date';
            const score = `${m.goals_for}-${m.goals_against}`;
            const fields = m.updated_fields.map((f: string) => f === 'manager' ? 'manager' : 'formation').join(' + ');
            return `• vs ${m.opponent} (${score}, ${date}) — updated: ${fields}`;
          }).join('\n');
          setNotificationModal({ title: 'Match Updated', message: `Match updated successfully!\n\nAlso updated ${data.propagated.length} other matches against the same opponent:\n${lines}`, type: 'success' });
        } else {
          setNotificationModal({ title: 'Success', message: 'Match updated successfully!', type: 'success' });
        }
      } else {
        setNotificationModal({ title: 'Error', message: 'Failed to update match.', type: 'error' });
      }
    } catch (error) {
      console.error('Error updating match:', error);
      setNotificationModal({ title: 'Error', message: 'Error updating match.', type: 'error' });
    }
  };

  const fetchAllPlayers = async () => {
    try {
      const res = await fetch('/api/players');
      if (res.ok) {
        const data = await res.json();
        setAllPlayers(data);
      }
    } catch (error) {
      console.error('Error fetching players:', error);
    }
  };

  const handleAddPlayerToMatch = async (playerId: number | null, name: string, position: string) => {
    if (!editingMatch) return;
    try {
      const res = await fetch(`/api/matches/${editingMatch.id}/players`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ player_id: playerId, name, position }),
      });
      if (res.ok) {
        const data = await res.json();
        const newStat = {
          player_id: data.player_id,
          name: data.name,
          goals: 0,
          assists: 0,
          rating: 0,
          yellow_cards: 0,
          red_cards: 0,
        };
        setEditingMatch({
          ...editingMatch,
          player_stats: [...(editingMatch.player_stats || []), newStat],
        });
        setIsAddingPlayer(false);
        setPlayerSearchQuery('');
        setNewPlayerName('');
        setNewPlayerPosition('');
        fetchAllPlayers();
      } else {
        const data = await res.json().catch(() => ({}));
        setNotificationModal({ title: 'Error', message: data.error || 'Failed to add player', type: 'error' });
      }
    } catch (error) {
      console.error('Error adding player to match:', error);
      setNotificationModal({ title: 'Error', message: 'Error adding player to match', type: 'error' });
    }
  };

  const handleDeleteMatch = async (matchId: number) => {
    setNotificationModal({
      title: 'Confirm Delete',
      message: 'Are you sure you want to delete this match?',
      type: 'warning',
      showCancel: true,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setNotificationModal(null);
        try {
          const res = await fetch(`/api/matches/${matchId}`, {
            method: 'DELETE',
          });

          if (res.ok) {
            const data = await res.json();
            setEditingMatch(null);
            if (selectedSeason) {
              fetchSeasonStats(selectedSeason.id, selectedCompetition);
              fetchSeasonManagers(selectedSeason.id, selectedCompetition);
            }
            // Show undo toast instead of alert
            if (data.deletedMatch) {
              const matchInfo = data.deletedMatch;
              showUndoToast(
                `Match vs ${matchInfo.opponent} (${matchInfo.goals_for}-${matchInfo.goals_against}) deleted`,
                async () => {
                  try {
                    const restoreRes = await fetch('/api/matches/restore', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ match: data.deletedMatch, playerStats: data.deletedPlayerStats, goalEvents: data.deletedGoalEvents }),
                    });
                    if (restoreRes.ok && selectedSeason) {
                      fetchSeasonStats(selectedSeason.id, selectedCompetition);
                      fetchSeasonManagers(selectedSeason.id, selectedCompetition);
                    }
                  } catch (e) {
                    console.error('Failed to restore match:', e);
                  }
                }
              );
            }
          } else {
            setNotificationModal({ title: 'Error', message: 'Failed to delete match.', type: 'error' });
          }
        } catch (error) {
          console.error('Error deleting match:', error);
          setNotificationModal({ title: 'Error', message: 'Error deleting match.', type: 'error' });
        }
      },
    });
  };

  const topScorers = [...playerStats].sort((a, b) => b.goals - a.goals).filter(p => p.goals > 0);
  const topAssisters = [...playerStats].sort((a, b) => b.assists - a.assists).filter(p => p.assists > 0);

  const displayedScorers = showAllScorers ? topScorers : topScorers.slice(0, 5);
  const displayedAssisters = showAllAssisters ? topAssisters : topAssisters.slice(0, 5);

  const getLastName = (fullName: string) => {
    const parts = fullName.trim().split(' ');
    return parts.length > 1 ? parts[parts.length - 1] : fullName;
  };

  const COMPETITION_QUALITY: Record<string, number> = {
    'Champions League': 1,
    'CL Qualifiers': 0.75,
    'Europa League': 0.85,
    'EL Qualifiers': 0.65,
    'Conference League': 0.7,
    'ECL Qualifiers': 0.55,
    "Ligat Ha'Al": 0.5,
    'Toto Cup': 0.25,
    'State Cup': 0,
    'Super Cup': 0.5,
  };

  const getMatchRating = (m: Match): number => {
    // 1. Goals: 0.2 per goal scored
    const goalScore = m.goals_for * 0.2;

    // 2. Competition quality
    const compScore = COMPETITION_QUALITY[m.competition] ?? 0.25;

    // 3. Advanced stats composite (normalized to ~0-1 range each, then averaged)
    const advancedFactors: number[] = [];
    // Possession: 60%+ is great → normalize 0-100 to 0-1
    if (m.possession > 0) advancedFactors.push(Math.min(m.possession / 70, 1));
    // xG: 2.0+ is great → normalize
    if (m.xg > 0) advancedFactors.push(Math.min(m.xg / 2.5, 1));
    // OPPDA: higher is better pressing → normalize (30+ is great)
    if (m.oppda > 0) advancedFactors.push(Math.min(m.oppda / 40, 1));
    // Shot conversion: higher is better
    if (m.total_shots > 0) {
      const conv = (m.goals_for / m.total_shots) * 100;
      advancedFactors.push(Math.min(conv / 25, 1));
    }
    // Pass accuracy
    if (m.pass_accuracy > 0) advancedFactors.push(Math.min(m.pass_accuracy / 90, 1));
    // Clear cut chances: 4+ is great
    if (m.clear_cut_chances > 0) advancedFactors.push(Math.min(m.clear_cut_chances / 5, 1));

    const advancedScore = advancedFactors.length > 0
      ? (advancedFactors.reduce((a, b) => a + b, 0) / advancedFactors.length)
      : 0;

    // Result bonus: win = 0.5, draw = 0, loss = -0.3
    const resultBonus = m.goals_for > m.goals_against ? 0.5 : m.goals_for === m.goals_against ? 0 : -0.3;

    // Goal difference bonus: 0.1 per goal diff (capped)
    const gdBonus = Math.min((m.goals_for - m.goals_against) * 0.1, 0.5);

    return goalScore + compScore + advancedScore + resultBonus + gdBonus;
  };

  const getBestAndWorstMatches = (matchList: Match[]) => {
    if (matchList.length === 0) return { best: null, worst: null };
    let best = matchList[0];
    let worst = matchList[0];
    let bestRating = getMatchRating(best);
    let worstRating = bestRating;
    for (const m of matchList) {
      const r = getMatchRating(m);
      if (r > bestRating) { best = m; bestRating = r; }
      if (r < worstRating) { worst = m; worstRating = r; }
    }
    return { best, worst, bestRating, worstRating };
  };

  const getPlayerOfTheMonth = (matchList: Match[]) => {
    if (matchList.length === 0) return null;
    const playerMap: Record<string, { goals: number; assists: number; avgRating: number; ratingCount: number; matches: number }> = {};
    matchList.forEach(m => {
      m.player_stats?.forEach(ps => {
        if (!playerMap[ps.name]) playerMap[ps.name] = { goals: 0, assists: 0, avgRating: 0, ratingCount: 0, matches: 0 };
        playerMap[ps.name].goals += ps.goals;
        playerMap[ps.name].assists += ps.assists;
        playerMap[ps.name].matches += 1;
        if (ps.rating && ps.rating > 0) {
          playerMap[ps.name].avgRating += ps.rating;
          playerMap[ps.name].ratingCount += 1;
        }
      });
    });
    // Score: goals * 3 + assists * 2 + avg_rating_bonus
    let bestPlayer: string | null = null;
    let bestScore = -Infinity;
    for (const [name, stats] of Object.entries(playerMap)) {
      const avgRating = stats.ratingCount > 0 ? stats.avgRating / stats.ratingCount : 0;
      const score = stats.goals * 3 + stats.assists * 2 + (avgRating > 0 ? avgRating / 10 : 0);
      if (score > bestScore) { bestScore = score; bestPlayer = name; }
    }
    if (!bestPlayer) return null;
    const p = playerMap[bestPlayer];
    return {
      name: bestPlayer,
      goals: p.goals,
      assists: p.assists,
      avgRating: p.ratingCount > 0 ? (p.avgRating / p.ratingCount).toFixed(2) : null,
      matches: p.matches,
    };
  };

  const getMonthlySummary = (startMonth: string, endMonth: string) => {
    if (!startMonth) return null;

    const filteredMatches = matches.filter(m => {
      if (!m.match_date) return false;
      const matchMonth = m.match_date.substring(0, 7); // YYYY-MM
      if (endMonth) {
        return matchMonth >= startMonth && matchMonth <= endMonth;
      }
      return matchMonth === startMonth;
    });

    if (filteredMatches.length === 0) return null;

    const len = filteredMatches.length;
    const cleanSheets = filteredMatches.filter(m => m.goals_against === 0).length;
    const totalShots = filteredMatches.reduce((acc, m) => acc + (m.total_shots || 0), 0);
    const shotsOnTarget = filteredMatches.reduce((acc, m) => acc + (m.shots_on_target || 0), 0);

    // Top scorers/assisters from match player_stats
    const playerMap: Record<string, { goals: number; assists: number }> = {};
    filteredMatches.forEach(m => {
      m.player_stats?.forEach(ps => {
        if (!playerMap[ps.name]) playerMap[ps.name] = { goals: 0, assists: 0 };
        playerMap[ps.name].goals += ps.goals;
        playerMap[ps.name].assists += ps.assists;
      });
    });
    const topScorers = Object.entries(playerMap)
      .filter(([, v]) => v.goals > 0)
      .sort((a, b) => b[1].goals - a[1].goals)
      .slice(0, 5)
      .map(([name, v]) => ({ name, goals: v.goals }));
    const topAssisters = Object.entries(playerMap)
      .filter(([, v]) => v.assists > 0)
      .sort((a, b) => b[1].assists - a[1].assists)
      .slice(0, 5)
      .map(([name, v]) => ({ name, assists: v.assists }));

    const stats = {
      matches: len,
      wins: filteredMatches.filter(m => m.goals_for > m.goals_against).length,
      draws: filteredMatches.filter(m => m.goals_for === m.goals_against).length,
      losses: filteredMatches.filter(m => m.goals_for < m.goals_against).length,
      goalsFor: filteredMatches.reduce((acc, m) => acc + m.goals_for, 0),
      goalsAgainst: filteredMatches.reduce((acc, m) => acc + m.goals_against, 0),
      avgPossession: (filteredMatches.reduce((acc, m) => acc + m.possession, 0) / len).toFixed(1),
      avgXg: (filteredMatches.reduce((acc, m) => acc + m.xg, 0) / len).toFixed(2),
      cleanSheets,
      avgOppda: (filteredMatches.reduce((acc, m) => acc + m.oppda, 0) / len).toFixed(2),
      avgShotConversion: totalShots > 0 ? ((filteredMatches.reduce((acc, m) => acc + m.goals_for, 0) / totalShots) * 100).toFixed(1) : '0',
      shotsOnTarget,
      totalShots,
      avgPassAccuracy: (filteredMatches.reduce((acc, m) => acc + (m.pass_accuracy || 0), 0) / len).toFixed(1),
      totalCorners: filteredMatches.reduce((acc, m) => acc + (m.corners || 0), 0),
      totalFouls: filteredMatches.reduce((acc, m) => acc + (m.fouls || 0), 0),
      totalClearCutChances: filteredMatches.reduce((acc, m) => acc + (m.clear_cut_chances || 0), 0),
      totalWoodwork: filteredMatches.reduce((acc, m) => acc + (m.woodwork || 0), 0),
      totalOffsides: filteredMatches.reduce((acc, m) => acc + (m.offsides || 0), 0),
      totalPenaltiesWon: filteredMatches.reduce((acc, m) => acc + (m.penalties_won || 0), 0),
      totalPenaltiesScored: filteredMatches.reduce((acc, m) => acc + (m.penalties_scored || 0), 0),
      topScorers,
      topAssisters,
      matchList: filteredMatches.sort((a, b) => (a.match_date || '').localeCompare(b.match_date || '')),
      ...getBestAndWorstMatches(filteredMatches),
      playerOfTheMonth: getPlayerOfTheMonth(filteredMatches),
    };

    return stats;
  };

  const monthlySummary = getMonthlySummary(summaryStartMonth || summaryMonth, summaryEndMonth);

  // Compute available months from match data for the summary dropdowns
  // Lookup map: manager name → { season: {wins,draws,losses}, allTime: {wins,draws,losses} }
  const managerRecordMap = useMemo(() => {
    const map: Record<string, { season: { wins: number; draws: number; losses: number }; allTime: { wins: number; draws: number; losses: number } }> = {};
    for (const m of seasonManagers) {
      map[m.name] = { season: m.season, allTime: m.allTime };
    }
    return map;
  }, [seasonManagers]);

  const availableMonths = useMemo(() => {
    const monthSet = new Set<string>();
    matches.forEach(m => {
      if (m.match_date) {
        monthSet.add(m.match_date.substring(0, 7)); // YYYY-MM
      }
    });
    return Array.from(monthSet).sort();
  }, [matches]);

  // Keyboard navigation for match detail modal (arrows) and edit modal (Enter to save)
  useEffect(() => {
    if (!viewingMatchId && !editingMatch) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (viewingMatchId && !editingMatch) {
        const sortedForNav = matches.slice().sort((a, b) => (b.match_date || '').localeCompare(a.match_date || ''));
        const currentIdx = sortedForNav.findIndex(m => m.id === viewingMatchId);
        if (e.key === 'ArrowLeft' && currentIdx > 0) {
          e.preventDefault();
          setViewingMatchId(sortedForNav[currentIdx - 1].id);
        } else if (e.key === 'ArrowRight' && currentIdx < sortedForNav.length - 1) {
          e.preventDefault();
          setViewingMatchId(sortedForNav[currentIdx + 1].id);
        }
      }
      if (editingMatch && e.key === 'Enter' && !e.shiftKey) {
        const target = e.target as HTMLElement;
        // Don't trigger save if user is in a textarea or a select
        if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return;
        e.preventDefault();
        handleUpdateMatch();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewingMatchId, editingMatch, matches]);

  const formatMonthLabel = (ym: string) => {
    const [year, month] = ym.split('-');
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${monthNames[parseInt(month, 10) - 1]} ${year}`;
  };

  const navigateToPlayer = (playerName: string) => {
    const player = playerStats.find(p => p.name === playerName);
    if (player) handlePlayerClick(player);
  };

  const handlePlayerClick = (player: PlayerStat) => {
    setSelectedPlayerCard(player);
    setEditingPlayerName(player.name);
    setIsEditingPlayerName(false);
    setAddingCardType(null);
    setPlayerCardGoalFilter(false);
  };

  const navigateToPlayerGoals = (playerName: string) => {
    const player = playerStats.find(p => p.name === playerName);
    if (player) {
      setSelectedPlayerCard(player);
      setEditingPlayerName(player.name);
      setIsEditingPlayerName(false);
      setAddingCardType(null);
      setPlayerCardGoalFilter(true);
    }
  };

  const handleUpdatePlayerName = async (mergeInto?: 'current' | 'existing') => {
    if (!selectedPlayerCard || !editingPlayerName.trim()) return;
    const trimmedName = editingPlayerName.trim();
    if (trimmedName === selectedPlayerCard.name && !mergeInto) {
      setIsEditingPlayerName(false);
      return;
    }
    try {
      const res = await fetch(`/api/players/${selectedPlayerCard.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmedName, position: selectedPlayerCard.position, mergeInto }),
      });
      if (res.status === 409) {
        // Conflict — show merge dialog
        const data = await res.json();
        setMergeConflict({
          currentPlayer: data.currentPlayer,
          existingPlayer: data.existingPlayer,
          newName: trimmedName,
        });
        return;
      }
      if (res.ok) {
        setMergeConflict(null);
        setIsEditingPlayerName(false);
        setEditingPlayerName(trimmedName);
        // Close the player card and refetch
        setSelectedPlayerCard(null);
        if (selectedSeason) fetchSeasonStats(selectedSeason.id, selectedCompetition);
      } else {
        const data = await res.json().catch(() => ({}));
        setNotificationModal({ title: 'Error', message: data.error || 'Failed to update player name', type: 'error' });
      }
    } catch (error) {
      console.error('Error updating player name:', error);
      setNotificationModal({ title: 'Error', message: 'Error updating player name', type: 'error' });
    }
  };

  const handleUpdatePlayerPosition = async (position: string) => {
    if (!selectedPlayerCard) return;
    try {
      const res = await fetch(`/api/players/${selectedPlayerCard.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: selectedPlayerCard.name, position: position || null }),
      });
      if (res.ok) {
        const updatedPlayer = { ...selectedPlayerCard, position: position || null };
        setPlayerStats(prev => prev.map(p => p.id === selectedPlayerCard.id ? updatedPlayer : p));
        setSelectedPlayerCard(updatedPlayer);
      }
    } catch (error) {
      console.error('Error updating player position:', error);
    }
  };

  const handleUpdatePlayerMatchStats = async (matchId: number, playerId: number) => {
    try {
      const payload = {
        goals: Number(editingPlayerMatchStats.goals) || 0,
        assists: Number(editingPlayerMatchStats.assists) || 0,
        rating: Number(editingPlayerMatchStats.rating) || 0,
        yellow_cards: Number(editingPlayerMatchStats.yellow_cards) || 0,
        red_cards: Number(editingPlayerMatchStats.red_cards) || 0,
      };
      const res = await fetch(`/api/matches/${matchId}/players/${playerId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setEditingPlayerMatchId(null);
        if (selectedSeason) fetchSeasonStats(selectedSeason.id, selectedCompetition);
      } else {
        setNotificationModal({ title: 'Error', message: 'Failed to update player stats.', type: 'error' });
      }
    } catch (error) {
      console.error('Error updating player match stats:', error);
      setNotificationModal({ title: 'Error', message: 'Error updating player stats.', type: 'error' });
    }
  };

  const handleToggleCardForMatch = async (matchId: number, playerId: number, cardType: 'yellow' | 'red', currentValue: number) => {
    try {
      const match = matches.find(m => m.id === matchId);
      const stat = match?.player_stats?.find(ps => ps.player_id === playerId);
      if (!stat) return;
      const payload = {
        goals: stat.goals,
        assists: stat.assists,
        rating: stat.rating || 0,
        yellow_cards: cardType === 'yellow' ? (currentValue > 0 ? 0 : 1) : (stat.yellow_cards || 0),
        red_cards: cardType === 'red' ? (currentValue > 0 ? 0 : 1) : (stat.red_cards || 0),
      };
      const res = await fetch(`/api/matches/${matchId}/players/${playerId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        if (selectedSeason) fetchSeasonStats(selectedSeason.id, selectedCompetition);
      }
    } catch (error) {
      console.error('Error toggling card:', error);
    }
  };

  const getPlayerMatchHistory = (playerId: number) => {
    return matches
      .filter(m => m.player_stats?.some(ps => ps.player_id === playerId))
      .map(m => {
        const stat = m.player_stats?.find(ps => ps.player_id === playerId);
        return {
          match_id: m.id,
          match_date: m.match_date,
          opponent: m.opponent,
          competition: m.competition,
          goals_for: m.goals_for,
          goals_against: m.goals_against,
          goals: stat?.goals || 0,
          assists: stat?.assists || 0,
          rating: stat?.rating || 0,
          yellow_cards: stat?.yellow_cards || 0,
          red_cards: stat?.red_cards || 0,
        };
      });
  };

  const selectedPlayerHistory = selectedPlayerCard ? getPlayerMatchHistory(selectedPlayerCard.id) : [];
  const selectedPlayerTotalGoals = selectedPlayerHistory.reduce((acc, m) => acc + m.goals, 0);
  const selectedPlayerTotalAssists = selectedPlayerHistory.reduce((acc, m) => acc + m.assists, 0);
  const selectedPlayerTotalYellows = selectedPlayerHistory.reduce((acc, m) => acc + m.yellow_cards, 0);
  const selectedPlayerTotalReds = selectedPlayerHistory.reduce((acc, m) => acc + m.red_cards, 0);

  // Season-wide totals
  const seasonTotalGoalsFor = matches.reduce((acc, m) => acc + m.goals_for, 0);
  const seasonTotalGoalsAgainst = matches.reduce((acc, m) => acc + m.goals_against, 0);
  const seasonTotalAssists = playerStats.reduce((acc, p) => acc + p.assists, 0);
  const seasonTotalYellowCards = playerStats.reduce((acc, p) => acc + (p.yellow_cards || 0), 0);
  const seasonTotalRedCards = playerStats.reduce((acc, p) => acc + (p.red_cards || 0), 0);
  const seasonWins = matches.filter(m => m.goals_for > m.goals_against).length;
  const seasonDraws = matches.filter(m => m.goals_for === m.goals_against).length;
  const seasonLosses = matches.filter(m => m.goals_for < m.goals_against).length;

  // Suspension data from server (per-player per-competition)
  const selectedPlayerCards = selectedPlayerCard ? (playerCardsByCompetition[selectedPlayerCard.id] || {}) : {};

  // Goal timing chart data
  const goalTimingChartData = goalTiming ? [
    { period: '0-15', goals: goalTiming['0-15'] || 0 },
    { period: '15-30', goals: goalTiming['15-30'] || 0 },
    { period: '30-45', goals: goalTiming['30-45'] || 0 },
    { period: '45+', goals: goalTiming['45+'] || 0 },
    { period: '45-60', goals: goalTiming['45-60'] || 0 },
    { period: '60-75', goals: goalTiming['60-75'] || 0 },
    { period: '75-90', goals: goalTiming['75-90'] || 0 },
    { period: '90+', goals: goalTiming['90+'] || 0 },
  ] : [];

  const positionGoalsData = (() => {
    const grouped: Record<string, number> = { 'Goalkeeper': 0, 'Defender': 0, 'Midfielder': 0, 'Attacker': 0 };
    playerStats.forEach(p => {
      if (p.position && grouped[p.position] !== undefined) {
        grouped[p.position] += p.goals;
      }
    });
    return Object.entries(grouped)
      .filter(([, v]) => v > 0)
      .map(([name, value]) => ({ name, value }));
  })();

  const positionAssistsData = (() => {
    const grouped: Record<string, number> = { 'Goalkeeper': 0, 'Defender': 0, 'Midfielder': 0, 'Attacker': 0 };
    playerStats.forEach(p => {
      if (p.position && grouped[p.position] !== undefined) {
        grouped[p.position] += p.assists;
      }
    });
    return Object.entries(grouped)
      .filter(([, v]) => v > 0)
      .map(([name, value]) => ({ name, value }));
  })();

  const sectionStyle = (id: string): React.CSSProperties => ({ order: sectionOrder.indexOf(id) });

  const navigateToHome = () => {
    setSelectedSeason(null);
    setMatches([]);
    setPlayerStats([]);
    setStreaks(null);
    setLastMatch(null);
    setGoalPartnershipsData(null);
    setClutchData(null);
    setShowAllPartnerships(false);
    if (!teamOverviewData) fetchTeamOverview();
  };

  return (
    <div data-theme={isDarkMode ? 'dark' : 'light'} className={cn("min-h-[100dvh] font-sans pb-6 sm:pb-12 transition-colors duration-300", isDarkMode ? "text-gray-100" : "text-gray-900", !customBgColor && (isDarkMode ? "bg-[#0a0a0f]" : "bg-[#f0f2f5]"))} style={customBgColor ? { backgroundColor: customBgColor } : undefined} onClick={() => showBgPicker && setShowBgPicker(false)}>
      <header className="text-white sticky top-0 z-10 shadow-lg shadow-black/40 transition-colors duration-500 border-b border-white/10" style={{ backgroundColor: theme.primary }}>
        <div className="mx-auto px-1.5 sm:px-3 lg:px-8 xl:px-12 h-12 sm:h-16 flex items-center justify-between gap-1.5 sm:gap-2 max-w-full overflow-x-auto scrollbar-hide">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            {((selectedSeason && matches.length > 0) || (!selectedSeason && teamOverviewData)) && (
              <button
                onClick={() => setIsSideNavOpen(!isSideNavOpen)}
                className="p-1.5 rounded-md text-white/80 hover:text-white hover:bg-white/10 transition-colors flex-shrink-0"
                title="Navigate sections"
              >
                <Menu className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            )}
            <div className="p-1.5 bg-white/15 rounded-lg hidden sm:block">
              <Trophy className="w-5 h-5 flex-shrink-0" />
            </div>
            <h1 className="text-sm sm:text-lg font-bold tracking-tight truncate">
              {selectedSeason?.team_name ? (
                <span className="cursor-pointer hover:underline transition-colors" onClick={() => navigateToHome()}>{selectedSeason.team_name} FM Stats</span>
              ) : teamOverviewData?.teamName ? (
                <span>{teamOverviewData.teamName} FM Stats</span>
              ) : 'FM Stats Tracker'}
            </h1>
            {appVersion && <span className="text-[10px] text-gray-500 font-normal ml-1 self-end mb-0.5">v{appVersion}</span>}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            <button
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="p-1.5 rounded-md text-white/80 hover:text-white hover:bg-white/10 transition-colors"
              title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {isDarkMode ? <Sun className="w-4 h-4 sm:w-5 sm:h-5" /> : <Moon className="w-4 h-4 sm:w-5 sm:h-5" />}
            </button>
            <div className="relative">
              <button
                onClick={() => setShowBgPicker(!showBgPicker)}
                className={cn("p-1.5 rounded-md transition-colors", showBgPicker ? "text-white bg-white/20" : "text-white/80 hover:text-white hover:bg-white/10")}
                title="Change background color"
              >
                <Palette className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
              {showBgPicker && (
                <div className="absolute right-0 top-full mt-2 bg-[#1a1a2e] border border-gray-700 rounded-xl p-3 shadow-2xl shadow-black/50 z-50 w-48" onClick={e => e.stopPropagation()}>
                  <p className="text-[10px] text-gray-400 uppercase tracking-wider mb-2 font-semibold">Background Color</p>
                  <div className="grid grid-cols-5 gap-1.5 mb-2">
                    {[
                      { color: '#0a0a0f', label: 'Default Dark' },
                      { color: '#0f172a', label: 'Navy' },
                      { color: '#0c1222', label: 'Deep Blue' },
                      { color: '#0d1117', label: 'GitHub Dark' },
                      { color: '#1a1a2e', label: 'Purple Night' },
                      { color: '#0f0f0f', label: 'Pure Dark' },
                      { color: '#071a0e', label: 'Forest' },
                      { color: '#1a0a0a', label: 'Dark Red' },
                      { color: '#141020', label: 'Indigo' },
                      { color: '#1c1917', label: 'Warm Dark' },
                      { color: '#f0f2f5', label: 'White' },
                    ].map(({ color, label }) => (
                      <button
                        key={color}
                        onClick={() => {
                          const val = color === '#0a0a0f' ? null : color;
                          setCustomBgColor(val);
                          if (val) localStorage.setItem('fm-custom-bg-color', val);
                          else localStorage.removeItem('fm-custom-bg-color');
                          if (color === '#f0f2f5') setIsDarkMode(false);
                          else if (!isDarkMode) setIsDarkMode(true);
                        }}
                        className={cn("w-7 h-7 rounded-lg border-2 transition-all hover:scale-110", customBgColor === color || (!customBgColor && color === '#0a0a0f') ? 'border-white ring-1 ring-white/30' : 'border-gray-600 hover:border-gray-400')}
                        style={{ backgroundColor: color }}
                        title={label}
                      />
                    ))}
                  </div>
                  <div className="border-t border-gray-700 pt-2 mt-1">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <span className="text-[10px] text-gray-400">Custom:</span>
                      <input
                        type="color"
                        value={customBgColor || '#0a0a0f'}
                        onChange={e => {
                          setCustomBgColor(e.target.value);
                          localStorage.setItem('fm-custom-bg-color', e.target.value);
                          if (!isDarkMode) setIsDarkMode(true);
                        }}
                        className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                      />
                      {customBgColor && (
                        <button onClick={() => { setCustomBgColor(null); localStorage.removeItem('fm-custom-bg-color'); }} className="text-[10px] text-gray-500 hover:text-white ml-auto">Reset</button>
                      )}
                    </label>
                  </div>
                </div>
              )}
            </div>
            {((selectedSeason && matches.length > 0) || (!selectedSeason && teamOverviewData)) && (
              <button
                onClick={() => { setIsEditingLayout(!isEditingLayout); setIsSideNavOpen(false); }}
                className={cn("p-1.5 rounded-md transition-colors", isEditingLayout ? "text-blue-400 bg-blue-500/20 hover:bg-blue-500/30" : "text-white/80 hover:text-white hover:bg-white/10")}
                title={isEditingLayout ? 'Done editing layout' : 'Edit section layout'}
              >
                {isEditingLayout ? <Check className="w-4 h-4 sm:w-5 sm:h-5" /> : <Settings className="w-4 h-4 sm:w-5 sm:h-5" />}
              </button>
            )}
            <button
              onClick={() => {
                setNotificationModal({
                  title: 'Cloud Sync',
                  message: 'Push local data to cloud or pull from cloud?',
                  showCancel: true,
                  confirmLabel: 'Push to Cloud',
                  onConfirm: () => { setNotificationModal(null); pushToCloud(); },
                  secondaryAction: { label: 'Pull from Cloud', onClick: () => { setNotificationModal(null); syncFromCloud(); } },
                });
              }}
              disabled={isSyncing}
              className="p-1.5 rounded-md text-white/80 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-50"
              title="Cloud Sync"
            >
              <RefreshCw className={`w-4 h-4 sm:w-5 sm:h-5 ${isSyncing ? 'animate-spin' : ''}`} />
            </button>
            {/* Match-count anomaly alert icon */}
            {matchCountAnomalies.length > 0 && (
              <button
                onClick={() => setShowMatchCountAnomalies(!showMatchCountAnomalies)}
                className="relative p-1.5 rounded-md text-amber-400 hover:text-amber-300 hover:bg-amber-500/10 transition-colors flex-shrink-0"
                title={`${matchCountAnomalies.length} season(s) with over-limit match counts`}
              >
                <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5" />
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-white text-[8px] font-bold flex items-center justify-center">{matchCountAnomalies.length > 99 ? '99' : matchCountAnomalies.length}</span>
              </button>
            )}
            {/* Missing data alert icon */}
            {(() => {
              // Build combined player list from FM data + HoF historical entries
              const fmPlayers = teamOverviewData?.topPlayers || hallOfFameData?.allPlayers || [];
              const seen = new Set(fmPlayers.map((p: any) => p.name));
              // Add historical HoF players not in FM data
              const hofPlayers = (hallOfFameData?.rawEntries || [])
                .filter((e: any) => e.player_name && !seen.has(e.player_name) && ['top_scorer', 'most_appearances', 'legend', 'top_assister'].includes(e.category))
                .reduce((acc: any[], e: any) => {
                  if (!acc.find((p: any) => p.name === e.player_name)) {
                    acc.push({ name: e.player_name, position: hallOfFameData?.playerPositionMap?.[e.player_name] || null, shirtNumber: e.shirt_number, matches: e.numeric_value || 0, goals: 0, assists: 0 });
                    seen.add(e.player_name);
                  }
                  return acc;
                }, []);
              const allCombined = [...fmPlayers, ...hofPlayers];
              if (allCombined.length === 0) return null;
              // Exclude retired players from missing-data alert
              const retiredMap = hallOfFameData?.playerRetiredMap || {};
              const missingCount = allCombined.filter((p: any) => !p.retired && !retiredMap[p.name] && (!p.position || (p.shirtNumber ?? null) == null)).length;
              if (missingCount === 0) return null;
              return (
                <button
                  onClick={() => setShowMissingDataPlayers(!showMissingDataPlayers)}
                  className="relative p-1.5 rounded-md text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors flex-shrink-0"
                  title={`${missingCount} players missing position or shirt number`}
                >
                  <span className="text-sm sm:text-base font-bold">!</span>
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[8px] font-bold flex items-center justify-center">{missingCount > 99 ? '99' : missingCount}</span>
                </button>
              );
            })()}
            <button
              onClick={() => {
                if (selectedSeason) navigateToHome();
                setShowHallOfFame(true);
                if (!hallOfFameData) fetchHallOfFame();
              }}
              className={cn("p-1.5 rounded-md transition-colors", showHallOfFame && !selectedSeason ? "text-amber-400 bg-amber-500/20" : "text-white/80 hover:text-white hover:bg-white/10")}
              title="Hall of Fame"
            >
              <Medal className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            {(selectedSeason || showHallOfFame) && (
              <button
                onClick={() => { if (selectedSeason) navigateToHome(); setShowHallOfFame(false); }}
                className="p-1.5 rounded-md text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                title="Back to Home"
              >
                <Home className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            )}
            <select
              className="border-none text-white text-xs sm:text-sm rounded-md py-1 sm:py-1.5 pl-2 sm:pl-3 pr-6 sm:pr-8 focus:ring-2 focus:ring-white/20 max-w-[120px] sm:max-w-none flex-shrink-0"
              style={{ backgroundColor: theme.primary + 'cc' }}
              value={selectedSeason?.id || 'home'}
              onChange={(e) => {
                if (e.target.value === 'home') {
                  navigateToHome();
                } else {
                  const season = seasons.find(s => s.id === Number(e.target.value));
                  if (season) setSelectedSeason(season);
                }
              }}
            >
              <option value="home">All Seasons</option>
              {seasons.map(season => (
                <option key={season.id} value={season.id}>{season.name}</option>
              ))}
            </select>
            {selectedSeason && (
            <>
            <Button
              variant="outline"
              size="sm"
              className="bg-transparent border-white/30 text-white hover:bg-white/10 hover:text-white hidden md:flex p-1.5 lg:px-3"
              onClick={() => setShowMonthlySummary(true)}
            >
              <Calendar className="w-4 h-4 lg:mr-1" /> <span className="hidden lg:inline">Summary</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="bg-transparent border-amber-400/50 text-amber-100 hover:bg-amber-500/20 hover:text-white hidden md:flex p-1.5 lg:px-3"
              onClick={fetchSeasonSummary}
            >
              <Award className="w-4 h-4 lg:mr-1" /> <span className="hidden lg:inline">Season Review</span>
            </Button>
            </>
            )}
            <Button
              variant="outline"
              size="sm"
              className="bg-transparent border-white/30 text-white hover:bg-white/10 hover:text-white p-1.5 sm:px-3"
              onClick={() => { setIsCreatingSeason(true); setSeasonCreateMode('choose'); }}
            >
              <Plus className="w-4 h-4" /> <span className="hidden sm:inline ml-1">New Season</span>
            </Button>
            {!selectedSeason && (
            <Button
              variant="outline"
              size="sm"
              className="bg-gray-500/20 border-gray-400/50 text-gray-100 hover:bg-gray-500/30 hover:text-white p-1.5 sm:px-3"
              onClick={() => {
                setNotificationModal({
                  title: 'Backup',
                  message: 'Would you like to export (download) or import (upload) a backup file?',
                  showCancel: true,
                  confirmLabel: 'Export',
                  onConfirm: () => { setNotificationModal(null); handleExport(); },
                  secondaryAction: { label: 'Import', onClick: () => { setNotificationModal(null); handleImport(); } },
                });
              }}
              title="Backup (Export / Import)"
            >
              <Download className="w-4 h-4" />
            </Button>
            )}
            {selectedSeason && (
            <Button
              variant="outline"
              size="sm"
              className="bg-rose-500/20 border-rose-400/50 text-rose-100 hover:bg-rose-500/30 hover:text-white p-1.5 sm:px-3"
              onClick={handleDeleteData}
              title="Delete Data"
            >
              <Trash2 className="w-4 h-4" />
            </Button>
            )}
          </div>
        </div>
        {/* Competition filter - secondary row below toolbar */}
        {selectedSeason && competitions.length > 1 && <div className="px-3 lg:px-8 pb-2 flex items-center gap-1 overflow-x-auto scrollbar-hide">
          {competitions.map(comp => {
            const isActive = selectedCompetition === comp;
            return (
              <button
                key={comp}
                className={cn(
                  "flex-shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all",
                  isActive
                    ? "text-white border-white/30"
                    : "text-white/60 border-transparent hover:text-white hover:bg-white/10"
                )}
                style={isActive ? { backgroundColor: 'rgba(255,255,255,0.2)', borderColor: 'rgba(255,255,255,0.4)' } : {}}
                onClick={() => setSelectedCompetition(isActive && comp !== 'All' ? 'All' : comp)}
              >
                {comp === 'All' ? 'All' : comp}
              </button>
            );
          })}
          <button
            onClick={() => setShowCompetitionSetup(true)}
            className="flex-shrink-0 p-1 rounded-md text-white/60 hover:text-white hover:bg-white/10 transition-colors"
            title="Add competition"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>}
      </header>

      {/* Missing data players dropdown */}
      {showMissingDataPlayers && (() => {
        const teamName = teamOverviewData?.teamName || hallOfFameData?.teamName || '';
        const fmP = teamOverviewData?.topPlayers || hallOfFameData?.allPlayers || [];
        const seenD = new Set(fmP.map((p: any) => p.name));
        const hofP = (hallOfFameData?.rawEntries || [])
          .filter((e: any) => e.player_name && !seenD.has(e.player_name) && ['top_scorer', 'most_appearances', 'legend', 'top_assister'].includes(e.category))
          .reduce((acc: any[], e: any) => {
            if (!acc.find((p: any) => p.name === e.player_name)) {
              acc.push({ name: e.player_name, position: hallOfFameData?.playerPositionMap?.[e.player_name] || null, shirtNumber: e.shirt_number, matches: e.numeric_value || 0, goals: 0, assists: 0 });
              seenD.add(e.player_name);
            }
            return acc;
          }, []);
        const retiredMap = hallOfFameData?.playerRetiredMap || {};
        const missing = [...fmP, ...hofP].filter((p: any) => !p.retired && !retiredMap[p.name] && (!p.position || (p.shirtNumber ?? null) == null));
        return (
          <div className="fixed inset-0 z-[60]" onClick={() => setShowMissingDataPlayers(false)}>
            <div className="fixed top-14 sm:top-20 right-2 sm:right-4 z-[60] w-80 max-h-[70vh] bg-[#12121c] border border-rose-500/30 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden"
              onClick={e => e.stopPropagation()}>
              <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
                <span className="text-sm font-bold text-rose-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" /> Missing Data ({missing.length})
                </span>
                <button onClick={() => setShowMissingDataPlayers(false)} className="text-gray-500 hover:text-white"><X className="w-4 h-4" /></button>
              </div>
              <div className="overflow-y-auto max-h-[60vh] divide-y divide-gray-800/50">
                {missing.map((p: any) => (
                  <button key={p.name} className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-gray-800/30 transition-colors text-left"
                    onClick={() => {
                      setEditingHofEntry({
                        player_name: p.name, _original_name: p.name, team_name: teamName,
                        shirt_number: p.shirtNumber ?? null, position: p.position || null,
                        detail: '', category: 'most_appearances',
                        fm_goals: p.goals || 0, fm_assists: p.assists || 0, fm_apps: p.matches || p.apps || 0,
                        rw_goals: 0, rw_assists: 0, rw_apps: 0,
                        _scorer_id: null, _apps_id: null, _assist_id: null,
                        _is_legend: false, _legend_id: null,
                      });
                      setHofPlayerMatches(null);
                      setHofSplitMode(false); setHofSplitSelected(new Set()); setHofSplitNewName('');
                      setShowMissingDataPlayers(false);
                    }}>
                    <div className="min-w-0">
                      <span className="text-sm text-white block truncate">{p.name}</span>
                      <span className="text-[10px] text-gray-500">{p.matches || p.apps || 0} apps · {p.goals || 0}G {p.assists || 0}A</span>
                    </div>
                    <div className="flex gap-1.5 flex-shrink-0 ml-2">
                      {!p.position && <span className="text-[9px] text-rose-400 bg-rose-500/15 px-1.5 py-0.5 rounded">No Pos</span>}
                      {p.shirtNumber == null && <span className="text-[9px] text-rose-400 bg-rose-500/15 px-1.5 py-0.5 rounded">No #</span>}
                    </div>
                  </button>
                ))}
                {missing.length === 0 && (
                  <div className="px-4 py-6 text-center text-gray-500 text-sm">All players have complete data!</div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Match-count anomaly dropdown */}
      {showMatchCountAnomalies && (
        <div className="fixed inset-0 z-[60]" onClick={() => setShowMatchCountAnomalies(false)}>
          <div className="fixed top-14 sm:top-20 right-2 sm:right-4 z-[60] w-80 sm:w-96 max-h-[70vh] bg-[#12121c] border border-amber-500/30 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden"
            onClick={e => e.stopPropagation()}>
            <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
              <span className="text-sm font-bold text-amber-400 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" /> Match Count Anomalies ({matchCountAnomalies.length})
              </span>
              <button onClick={() => setShowMatchCountAnomalies(false)} className="text-gray-500 hover:text-white"><X className="w-4 h-4" /></button>
            </div>
            <div className="px-4 py-2 bg-amber-500/5 border-b border-amber-500/20">
              <p className="text-[10px] text-amber-300/80 leading-relaxed">
                Seasons where a competition has more matches than the realistic maximum. Usually means an OCR upload tagged a cup match as a league match.
              </p>
            </div>
            <div className="overflow-y-auto max-h-[55vh] divide-y divide-gray-800/50">
              {matchCountAnomalies.map((a: any, i: number) => (
                <button
                  key={i}
                  className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-800/30 transition-colors text-left"
                  onClick={() => {
                    // Navigate to the anomalous season and close the dropdown
                    const target = seasons.find(s => s.id === a.season_id);
                    if (target) {
                      setSelectedSeason(target);
                      setSelectedCompetition(a.competition);
                    }
                    setShowMatchCountAnomalies(false);
                  }}
                >
                  <div className="min-w-0">
                    <span className="text-sm text-white block truncate">{a.season_name}</span>
                    <span className="text-[10px] text-gray-400">{a.competition}</span>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0 ml-2">
                    <div className="text-right">
                      <div className="text-xs text-white font-bold">{a.match_count} / {a.max_allowed}</div>
                      <div className="text-[9px] text-amber-400">+{a.excess}</div>
                    </div>
                  </div>
                </button>
              ))}
              {matchCountAnomalies.length === 0 && (
                <div className="px-4 py-6 text-center text-gray-500 text-sm">No anomalies — all competitions within limits.</div>
              )}
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto px-1.5 sm:px-3 lg:px-8 xl:px-12 py-2 sm:py-6 flex flex-col gap-3 sm:gap-6" onClick={() => { if (expandedVenue) { setExpandedVenue(null); setVenueResultFilter(null); } }}>
        {/* Mobile-only Summary buttons */}
        {selectedSeason && (
        <div className="md:hidden space-y-2">
          <Button
            variant="outline"
            size="sm"
            className="w-full bg-[#12121c] border-gray-700 text-gray-300 hover:bg-gray-800 hover:text-white"
            onClick={() => setShowMonthlySummary(true)}
          >
            <Calendar className="w-4 h-4 mr-2" /> Monthly Summary
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="w-full bg-[#12121c] border-amber-400/30 text-amber-200 hover:bg-amber-500/10 hover:text-white"
            onClick={fetchSeasonSummary}
          >
            <Award className="w-4 h-4 mr-2" /> Season Review
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="w-full bg-[#12121c] border-rose-500/30 text-rose-300 hover:bg-rose-500/10 hover:text-white"
            onClick={handleDeleteSeason}
            disabled={!selectedSeason}
          >
            <Trash2 className="w-4 h-4 mr-2" /> Delete Season
          </Button>
        </div>
        )}

        {/* Hall of Fame */}
        {!selectedSeason && showHallOfFame && hallOfFameData && (
          <div className="space-y-6">
            {/* Header */}
            <div className="text-center py-6">
              <Medal className="w-12 h-12 mx-auto mb-3" style={{ color: theme.primary }} />
              <h2 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight">Hall of Fame</h2>
              <p className="text-lg mt-2" style={{ color: theme.primary }}>{TEAM_ENGLISH_NAMES[hallOfFameData.teamName] || hallOfFameData.teamName}</p>
              <p className="text-xs text-gray-500 mt-1">Est. {hallOfFameData.founded} · {hallOfFameData.totalTrophies} Trophies</p>
            </div>

            {/* Tabs */}
            <div className="flex justify-center gap-1 flex-wrap">
              {([['trophies', 'Trophies'], ['scorers', 'Top Scorers'], ['assists', 'Assists'], ['appearances', 'Appearances'], ['legends', 'Legends'], ['records', 'Records'], ['players', 'Search Players']] as const).map(([key, label]) => (
                <button key={key} onClick={() => setHofTab(key)}
                  className={cn("px-4 py-2 rounded-xl text-sm font-medium transition-colors",
                    hofTab === key ? 'text-white border' : 'text-gray-500 hover:text-gray-300 bg-gray-800/30'
                  )} style={hofTab === key ? { backgroundColor: theme.primary + '25', borderColor: theme.primary + '50', color: theme.primary } : {}}>
                  {label}
                </button>
              ))}
            </div>

            {/* Trophy Cabinet */}
            {hofTab === 'trophies' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {Object.entries(hallOfFameData.trophies).map(([key, trophy]: [string, any]) => {
                  const totalCount = trophy.years.length + trophy.fmYears.length;
                  if (totalCount === 0) return null;
                  return (
                    <div key={key} className="bg-[#12121c] rounded-2xl border border-gray-800 p-5">
                      <div className="flex items-center justify-between mb-4">
                        <h3 className="text-lg font-bold text-white">{trophy.name}</h3>
                        <span className="text-2xl font-extrabold" style={{ color: theme.primary }}>{totalCount}</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {trophy.years.map((y: string) => {
                          const rawEntry = hallOfFameData.rawEntries?.find((e: any) => e.category === key && e.detail?.includes(y));
                          return (
                            <button key={y} onClick={() => rawEntry && setEditingHofEntry({ ...rawEntry })}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 text-xs font-bold border border-emerald-500/25 hover:bg-emerald-500/25 transition-colors cursor-pointer">{y}</button>
                          );
                        })}
                        {trophy.fmYears.map((y: string) => (
                          <span key={y} className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-400 text-xs font-bold border border-amber-500/25">{y} *</span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Top Scorers */}
            {hofTab === 'scorers' && (() => {
              const allScorers = hallOfFameData.topScorers.filter((p: any) => p.goals >= 50);
              const showAll = hofShowAll.scorers;
              const displayed = showAll ? allScorers : hallOfFameData.topScorers.slice(0, 20);
              return (
              <div className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden">
                <div className="px-5 py-3 border-b border-gray-800">
                  <h3 className="text-lg font-bold text-white flex items-center gap-2"><Target className="w-5 h-5 text-emerald-400" /> All-Time Top Scorers</h3>
                </div>
                <div className="divide-y divide-gray-800/50">
                  {displayed.map((p: any, i: number) => {
                    const rawEntry = hallOfFameData.rawEntries?.find((e: any) => e.category === 'top_scorer' && e.player_name === p.name);
                    return (
                    <button key={p.name} className="w-full flex items-center gap-3 px-5 py-3 hover:bg-gray-800/30 transition-colors text-left"
                      onClick={() => editHofPlayer(rawEntry, { name: p.name, category: 'top_scorer', goals: p.goals, shirtNumber: p.shirtNumber, detail: p.detail })}>
                      <span className="text-gray-600 font-mono text-sm w-6 text-right flex-shrink-0">{i + 1}.</span>
                      <div className="w-10 h-12 rounded-md flex flex-col items-center justify-center flex-shrink-0" style={{ backgroundColor: theme.primary + '30', border: `1px solid ${theme.primary}50` }}>
                        <span className="text-xs font-black text-white">{p.shirtNumber ?? '?'}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-white truncate">
                          {p.name}
                          {p.realWorldGoals > 0 && p.fmGoals > 0
                            ? <span className="text-emerald-400 text-[10px] ml-1">★</span>
                            : p.isFromFm && <span className="text-amber-400 text-[10px] ml-1">*</span>}
                        </p>
                        <p className="text-[10px] text-gray-500">{p.detail}</p>
                        {p.realWorldGoals > 0 && p.fmGoals > 0 && <p className="text-[9px] text-emerald-500/60">{p.realWorldGoals} real-world + {p.fmGoals} FM</p>}
                      </div>
                      <span className="text-xl font-extrabold text-emerald-400 flex-shrink-0">{p.goals}</span>
                    </button>
                    );
                  })}
                </div>
                {(hallOfFameData.totalScorers || hallOfFameData.topScorers.length) > 20 && (
                  <button onClick={() => setHofShowAll({ ...hofShowAll, scorers: !showAll })}
                    className="w-full py-2.5 text-xs font-medium text-gray-400 hover:text-white hover:bg-gray-800/30 transition-colors border-t border-gray-800">
                    {showAll ? 'Show Less' : `Show More (50+ goals)`}
                  </button>
                )}
              </div>
              );
            })()}

            {/* Most Appearances */}
            {hofTab === 'appearances' && (() => {
              const allApps = hallOfFameData.mostAppearances.filter((p: any) => p.apps >= 100);
              const showAll = hofShowAll.appearances;
              const displayed = showAll ? allApps : hallOfFameData.mostAppearances.slice(0, 20);
              return (
              <div className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden">
                <div className="px-5 py-3 border-b border-gray-800">
                  <h3 className="text-lg font-bold text-white flex items-center gap-2"><Users className="w-5 h-5" style={{ color: theme.primary }} /> All-Time Most Appearances</h3>
                </div>
                <div className="divide-y divide-gray-800/50">
                  {displayed.map((p: any, i: number) => {
                    const rawEntry = hallOfFameData.rawEntries?.find((e: any) => e.category === 'most_appearances' && e.player_name === p.name);
                    return (
                    <button key={p.name} className="w-full flex items-center gap-3 px-5 py-3 hover:bg-gray-800/30 transition-colors text-left"
                      onClick={() => editHofPlayer(rawEntry, { name: p.name, category: 'most_appearances', apps: p.apps, shirtNumber: p.shirtNumber, detail: p.detail })}>
                      <span className="text-gray-600 font-mono text-sm w-6 text-right flex-shrink-0">{i + 1}.</span>
                      <div className="w-10 h-12 rounded-md flex flex-col items-center justify-center flex-shrink-0" style={{ backgroundColor: theme.primary + '30', border: `1px solid ${theme.primary}50` }}>
                        <span className="text-xs font-black text-white">{p.shirtNumber ?? '?'}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-white truncate">
                          {p.name}
                          {p.realWorldApps > 0 && p.fmApps > 0
                            ? <span className="text-emerald-400 text-[10px] ml-1">★</span>
                            : p.isFromFm && <span className="text-amber-400 text-[10px] ml-1">*</span>}
                        </p>
                        <p className="text-[10px] text-gray-500">{p.detail}</p>
                        {p.realWorldApps > 0 && p.fmApps > 0 && <p className="text-[9px]" style={{ color: theme.primary + '90' }}>{p.realWorldApps} real-world + {p.fmApps} FM</p>}
                      </div>
                      <span className="text-xl font-extrabold flex-shrink-0" style={{ color: theme.primary }}>{p.apps}</span>
                    </button>
                    );
                  })}
                </div>
                {(hallOfFameData.totalAppearances || hallOfFameData.mostAppearances.length) > 20 && (
                  <button onClick={() => setHofShowAll({ ...hofShowAll, appearances: !showAll })}
                    className="w-full py-2.5 text-xs font-medium text-gray-400 hover:text-white hover:bg-gray-800/30 transition-colors border-t border-gray-800">
                    {showAll ? 'Show Less' : `Show More (100+ apps)`}
                  </button>
                )}
              </div>
              );
            })()}

            {/* Top Assisters */}
            {hofTab === 'assists' && (() => {
              const allAssisters = (hallOfFameData.topAssisters || []).filter((p: any) => p.assists >= 50);
              const showAll = hofShowAll.assists;
              const displayed = showAll ? allAssisters : (hallOfFameData.topAssisters || []).slice(0, 20);
              return (
              <div className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden">
                <div className="px-5 py-3 border-b border-gray-800">
                  <h3 className="text-lg font-bold text-white flex items-center gap-2"><Sparkles className="w-5 h-5 text-blue-400" /> All-Time Top Assisters</h3>
                </div>
                <div className="divide-y divide-gray-800/50">
                  {displayed.map((p: any, i: number) => {
                    const rawEntry = hallOfFameData.rawEntries?.find((e: any) => e.category === 'top_assister' && e.player_name === p.name);
                    return (
                    <button key={p.name} className="w-full flex items-center gap-3 px-5 py-3 hover:bg-gray-800/30 transition-colors text-left"
                      onClick={() => editHofPlayer(rawEntry, { name: p.name, category: 'top_assister', shirtNumber: p.shirtNumber, detail: p.detail })}>
                      <span className="text-gray-600 font-mono text-sm w-6 text-right flex-shrink-0">{i + 1}.</span>
                      <div className="w-10 h-12 rounded-md flex flex-col items-center justify-center flex-shrink-0" style={{ backgroundColor: theme.primary + '30', border: `1px solid ${theme.primary}50` }}>
                        <span className="text-xs font-black text-white">{p.shirtNumber ?? '?'}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-white truncate">
                          {p.name}
                          {p.realWorldAssists > 0 && p.fmAssists > 0
                            ? <span className="text-emerald-400 text-[10px] ml-1">★</span>
                            : p.isFromFm && <span className="text-amber-400 text-[10px] ml-1">*</span>}
                        </p>
                        <p className="text-[10px] text-gray-500">{p.detail}</p>
                        {p.realWorldAssists > 0 && p.fmAssists > 0 && <p className="text-[9px] text-blue-400/60">{p.realWorldAssists} real-world + {p.fmAssists} FM</p>}
                      </div>
                      <span className="text-xl font-extrabold text-blue-400 flex-shrink-0">{p.assists}</span>
                    </button>
                    );
                  })}
                </div>
                {(hallOfFameData.totalAssisters || (hallOfFameData.topAssisters || []).length) > 20 && (
                  <button onClick={() => setHofShowAll({ ...hofShowAll, assists: !showAll })}
                    className="w-full py-2.5 text-xs font-medium text-gray-400 hover:text-white hover:bg-gray-800/30 transition-colors border-t border-gray-800">
                    {showAll ? 'Show Less' : `Show More (50+ assists)`}
                  </button>
                )}
              </div>
              );
            })()}

            {/* Legends */}
            {hofTab === 'legends' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
                {hallOfFameData.legends.filter((l: any) => l.name).map((legend: any, i: number) => {
                  const rawEntry = hallOfFameData.rawEntries?.find((e: any) => e.category === 'legend' && e.player_name === legend.name);
                  return (
                  <button key={legend.name || i} className="bg-[#12121c] rounded-2xl border border-gray-800 p-4 text-center hover:border-gray-600 transition-colors"
                    onClick={() => editHofPlayer(rawEntry, { name: legend.name, category: 'legend', shirtNumber: legend.shirtNumber, detail: legend.detail })}>
                    <div className="w-20 h-24 mx-auto rounded-lg flex flex-col items-center justify-center mb-3" style={{ backgroundColor: theme.primary + '25', border: `2px solid ${theme.primary}60` }}>
                      <span className="text-2xl font-black text-white">{legend.shirtNumber ?? '?'}</span>
                    </div>
                    <p className="text-sm font-bold text-white">{(legend.name || '').split(' ').pop() || '?'}</p>
                    <p className="text-[9px] text-gray-500 mt-0.5">{legend.name || ''}</p>
                    {(legend.goals > 0 || legend.assists > 0 || legend.apps > 0) && (
                      <div className="flex justify-center gap-2 mt-2 text-[9px]">
                        {legend.goals > 0 && <span className="text-emerald-400 font-bold">{legend.goals}G</span>}
                        {legend.assists > 0 && <span className="text-blue-400 font-bold">{legend.assists}A</span>}
                        {legend.apps > 0 && <span className="text-gray-400 font-bold">{legend.apps} Apps</span>}
                      </div>
                    )}
                    <p className="text-[9px] text-gray-600 mt-1 leading-relaxed">{legend.detail}</p>
                  </button>
                  );
                })}
              </div>
            )}

            {/* Records */}
            {hofTab === 'records' && (
              <div className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden">
                <div className="px-5 py-3 border-b border-gray-800">
                  <h3 className="text-lg font-bold text-white flex items-center gap-2"><Award className="w-5 h-5 text-amber-400" /> Club Records</h3>
                </div>
                <div className="divide-y divide-gray-800/50">
                  {hallOfFameData.records.map((r: any, i: number) => {
                    const rawEntry = !r.isFromFm ? hallOfFameData.rawEntries?.find((e: any) => e.category === 'record' && e.value === r.label) : null;
                    return (
                    <button key={i} className="w-full flex items-center justify-between px-5 py-3 hover:bg-gray-800/30 transition-colors text-left"
                      onClick={() => rawEntry ? setEditingHofEntry({ ...rawEntry }) : null}>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white">
                          {r.label}
                          {r.isFromFm && <span className="text-amber-400 text-[10px] ml-1">*</span>}
                        </p>
                        <p className="text-[10px] text-gray-500">{r.detail}</p>
                        {r.player && <p className="text-[10px] text-gray-600">{r.player}</p>}
                      </div>
                      <span className="text-xl font-extrabold text-white ml-4 flex-shrink-0">{r.value}</span>
                    </button>
                    );
                  })}
                </div>
              </div>
            )}


            {/* Player Search */}
            {hofTab === 'players' && (() => {
              const allPlayers = hallOfFameData.allPlayers || [];
              const query = hofPlayerSearch.toLowerCase().trim();
              const filtered = query ? allPlayers.filter((p: any) => p.name.toLowerCase().includes(query)) : allPlayers;
              return (
              <div className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden">
                <div className="px-5 py-3 border-b border-gray-800">
                  <h3 className="text-lg font-bold text-white flex items-center gap-2"><Search className="w-5 h-5 text-blue-400" /> Player Search</h3>
                  <div className="mt-2">
                    <input
                      type="text"
                      placeholder="Search by name..."
                      className="w-full bg-[#0a0a15] border border-gray-700 text-white rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 placeholder-gray-600"
                      value={hofPlayerSearch}
                      onChange={e => setHofPlayerSearch(e.target.value)}
                      autoFocus
                    />
                  </div>
                  {query && <p className="text-[10px] text-gray-500 mt-1">{filtered.length} player{filtered.length !== 1 ? 's' : ''} found</p>}
                </div>
                <div className="divide-y divide-gray-800/50 max-h-[60vh] overflow-y-auto">
                  {filtered.slice(0, 50).map((p: any, i: number) => (
                    <button key={p.name} className="w-full flex items-center gap-3 px-5 py-3 hover:bg-gray-800/30 transition-colors text-left"
                      onClick={() => {
                        const rawEntry = hallOfFameData.rawEntries?.find((e: any) => e.player_name === p.name);
                        editHofPlayer(rawEntry, { name: p.name, category: 'most_appearances', apps: p.matches, shirtNumber: p.shirtNumber, detail: '' });
                      }}>
                      <span className="text-gray-600 font-mono text-sm w-6 text-right flex-shrink-0">{i + 1}.</span>
                      <div className="w-10 h-12 rounded-md flex flex-col items-center justify-center flex-shrink-0" style={{ backgroundColor: theme.primary + '30', border: `1px solid ${theme.primary}50` }}>
                        <span className="text-xs font-black text-white">{p.shirtNumber ?? '?'}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-white truncate">{p.name}</p>
                        <div className="flex gap-3 text-[10px] mt-0.5">
                          <span className="text-emerald-400">{p.goals}G</span>
                          <span className="text-blue-400">{p.assists}A</span>
                          <span className="text-gray-400">{p.matches} Apps</span>
                          {p.avgRating && <span className="text-amber-400">★ {p.avgRating}</span>}
                        </div>
                      </div>
                    </button>
                  ))}
                  {filtered.length === 0 && (
                    <div className="px-5 py-8 text-center text-gray-500 text-sm">
                      {query ? 'No players found' : 'No player data available'}
                    </div>
                  )}
                  {filtered.length > 50 && (
                    <div className="px-5 py-2 text-center text-[10px] text-gray-500">
                      Showing first 50 of {filtered.length} results. Refine your search.
                    </div>
                  )}
                </div>
              </div>
              );
            })()}

            {/* Tab-specific legends */}
            {(hofTab === 'scorers' || hofTab === 'assists' || hofTab === 'appearances') && (
              <div className="text-center text-[10px] text-gray-600">
                <span className="text-amber-400">*</span> = FM only &nbsp; <span className="text-emerald-400">★</span> = FM + Real-World
              </div>
            )}
            {hofTab === 'trophies' && (
              <div className="text-center text-[10px] text-gray-600">
                <span className="text-amber-400 font-bold">Yellow</span> = FM &nbsp; <span className="text-emerald-400 font-bold">Green</span> = Real-World
              </div>
            )}
            {hofTab === 'records' && (
              <div className="text-center text-[10px] text-gray-600">
                <span className="text-amber-400">*</span> = FM &nbsp; No mark = Real-World
              </div>
            )}

            {/* Tab-specific action buttons */}
            <div className="flex justify-center gap-3 flex-wrap">
              {/* Add Player - only on scorers/assists/appearances */}
              {(hofTab === 'scorers' || hofTab === 'assists' || hofTab === 'appearances') && (
                <button
                  onClick={() => {
                    const teamName = hallOfFameData?.teamName || teamOverviewData?.teamName;
                    setEditingHofEntry({
                      player_name: '',
                      team_name: teamName,
                      shirt_number: null,
                      detail: '',
                      category: 'legend',
                      fm_goals: 0, fm_assists: 0, fm_apps: 0,
                      rw_goals: 0, rw_assists: 0, rw_apps: 0,
                      _scorer_id: null, _apps_id: null, _assist_id: null,
                      _is_legend: false, _legend_id: null,
                    });
                  }}
                  className="px-4 py-2 rounded-xl text-sm font-medium transition-colors border flex items-center gap-1.5 border-gray-700 text-gray-400 hover:text-white hover:border-gray-500 bg-[#12121c]"
                >
                  <Plus className="w-4 h-4" /> Add Player
                </button>
              )}
              {/* Add Trophy - only on trophies tab */}
              {hofTab === 'trophies' && (
                <button
                  onClick={() => { setHofNewEntry({ ...hofNewEntry, category: 'trophy_league', detail: '', value: '', numericValue: '' }); setShowHofAddForm(!showHofAddForm); }}
                  className={cn("px-4 py-2 rounded-xl text-sm font-medium transition-colors border flex items-center gap-1.5",
                    showHofAddForm ? "border-amber-500 text-amber-400 bg-amber-500/10" : "border-gray-700 text-gray-400 hover:text-white hover:border-gray-500 bg-[#12121c]"
                  )}
                >
                  <Plus className="w-4 h-4" /> Add Trophy
                </button>
              )}
              {/* Add Record - only on records tab */}
              {hofTab === 'records' && (
                <button
                  onClick={() => setShowHofAddForm(!showHofAddForm)}
                  className={cn("px-4 py-2 rounded-xl text-sm font-medium transition-colors border flex items-center gap-1.5",
                    showHofAddForm ? "border-amber-500 text-amber-400 bg-amber-500/10" : "border-gray-700 text-gray-400 hover:text-white hover:border-gray-500 bg-[#12121c]"
                  )}
                >
                  <Plus className="w-4 h-4" /> Add Record
                </button>
              )}
              <button
                onClick={() => setShowHallOfFame(false)}
                className="px-4 py-2 rounded-xl text-sm font-medium transition-colors border border-gray-700 text-gray-300 hover:text-white hover:border-gray-500 bg-[#12121c] hover:bg-gray-800/50"
              >
                Go to Stats Tracker →
              </button>
            </div>

            {/* Add Trophy Form */}
            {showHofAddForm && hofTab === 'trophies' && (
              <div className="bg-[#12121c] rounded-2xl border border-gray-800 p-5" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (document.getElementById('hof-add-trophy-btn') as HTMLButtonElement)?.click(); } }}>
                <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2"><Trophy className="w-4 h-4 text-amber-400" /> Add Trophy</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] text-gray-500 uppercase mb-1 block">Trophy Type</label>
                    <select className="w-full bg-[#0f0f1a] border border-gray-700 text-white rounded-lg px-3 py-2 text-sm outline-none"
                      value={hofNewEntry.category} onChange={e => setHofNewEntry({ ...hofNewEntry, category: e.target.value })}>
                      <option value="trophy_league">Ligat Ha'Al</option>
                      <option value="trophy_cup">State Cup</option>
                      <option value="trophy_toto">Toto Cup</option>
                      <option value="trophy_super">Super Cup</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-500 uppercase mb-1 block">Season / Year</label>
                    <input type="text" placeholder="e.g. 1994" className="w-full bg-[#0f0f1a] border border-gray-700 text-white rounded-lg px-3 py-2 text-sm outline-none placeholder-gray-600"
                      value={hofNewEntry.detail} onChange={e => setHofNewEntry({ ...hofNewEntry, detail: e.target.value })} />
                  </div>
                </div>
                <div className="flex justify-end gap-2 mt-4">
                  <button onClick={() => setShowHofAddForm(false)} className="px-3 py-1.5 text-sm text-gray-500 hover:text-white transition-colors">Cancel</button>
                  <button
                    disabled={!hofNewEntry.detail}
                    className="px-4 py-1.5 rounded-lg text-sm font-medium text-white disabled:opacity-40 transition-colors"
                    style={{ backgroundColor: theme.primary }}
                    id="hof-add-trophy-btn"
                    onClick={async () => {
                      const teamName = hallOfFameData?.teamName || teamOverviewData?.teamName;
                      const trophyValue = { trophy_league: "Ligat Ha'Al", trophy_cup: 'State Cup', trophy_toto: 'Toto Cup', trophy_super: 'Super Cup' }[hofNewEntry.category] || hofNewEntry.category;
                      let detail = hofNewEntry.detail.trim();
                      if (detail && !detail.includes('Season')) detail = `${detail} Season`;
                      await fetch(`/api/hall-of-fame/${encodeURIComponent(teamName)}`, {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ category: hofNewEntry.category, playerName: null, value: trophyValue, numericValue: 0, detail, shirtNumber: null, isFromFm: false }),
                      });
                      setHofNewEntry({ ...hofNewEntry, detail: '' });
                      await fetchHallOfFame(teamName);
                      setNotificationModal({ title: 'Added', message: 'Trophy added!', type: 'success' });
                    }}
                  >Add</button>
                </div>
              </div>
            )}

            {/* Add Record Form */}
            {showHofAddForm && hofTab === 'records' && (
              <div className="bg-[#12121c] rounded-2xl border border-gray-800 p-5" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (document.getElementById('hof-add-record-btn') as HTMLButtonElement)?.click(); } }}>
                <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2"><Award className="w-4 h-4 text-amber-400" /> Add Record</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-[10px] text-gray-500 uppercase mb-1 block">Record Description</label>
                    <input type="text" placeholder="e.g. Most wins in a season" className="w-full bg-[#0f0f1a] border border-gray-700 text-white rounded-lg px-3 py-2 text-sm outline-none placeholder-gray-600"
                      value={hofNewEntry.value} onChange={e => setHofNewEntry({ ...hofNewEntry, value: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-500 uppercase mb-1 block">Value</label>
                    <input type="number" placeholder="e.g. 28" className="w-full bg-[#0f0f1a] border border-gray-700 text-white rounded-lg px-3 py-2 text-sm outline-none placeholder-gray-600"
                      value={hofNewEntry.numericValue} onChange={e => setHofNewEntry({ ...hofNewEntry, numericValue: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-500 uppercase mb-1 block">Season</label>
                    <input type="text" placeholder="e.g. 1993/94" className="w-full bg-[#0f0f1a] border border-gray-700 text-white rounded-lg px-3 py-2 text-sm outline-none placeholder-gray-600"
                      value={hofNewEntry.detail} onChange={e => setHofNewEntry({ ...hofNewEntry, detail: e.target.value })} />
                  </div>
                </div>
                <div className="flex justify-end gap-2 mt-4">
                  <button onClick={() => setShowHofAddForm(false)} className="px-3 py-1.5 text-sm text-gray-500 hover:text-white transition-colors">Cancel</button>
                  <button
                    disabled={!hofNewEntry.value}
                    className="px-4 py-1.5 rounded-lg text-sm font-medium text-white disabled:opacity-40 transition-colors"
                    style={{ backgroundColor: theme.primary }}
                    id="hof-add-record-btn"
                    onClick={async () => {
                      const teamName = hallOfFameData?.teamName || teamOverviewData?.teamName;
                      await fetch(`/api/hall-of-fame/${encodeURIComponent(teamName)}`, {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ category: 'record', playerName: null, value: hofNewEntry.value, numericValue: Number(hofNewEntry.numericValue) || 0, detail: hofNewEntry.detail || null, shirtNumber: null, isFromFm: false }),
                      });
                      setHofNewEntry({ ...hofNewEntry, value: '', numericValue: '', detail: '' });
                      await fetchHallOfFame(teamName);
                      setNotificationModal({ title: 'Added', message: 'Record added!', type: 'success' });
                    }}
                  >Add</button>
                </div>
              </div>
            )}

          </div>
        )}

        {/* Hall of Fame Player Card Overlay */}
        {editingHofEntry && (() => {
          const eCat = editingHofEntry.category;
          const eIsTrophy = eCat?.startsWith('trophy_');
          const eIsRecord = eCat === 'record';
          const eIsPlayer = !eIsTrophy && !eIsRecord;
          const inputCls = "w-full bg-[#0f0f1a] border border-gray-700 text-white rounded-lg px-3 py-2 text-sm outline-none";
          const hasFm = editingHofEntry.fm_goals > 0 || editingHofEntry.fm_assists > 0 || editingHofEntry.fm_apps > 0;
          return (
          <div className="fixed inset-0 bg-black/70 z-[70] flex items-center justify-center p-4"
            onClick={() => setEditingHofEntry(null)}>
            <div className="bg-[#12121c] rounded-2xl border border-blue-500/50 p-5 w-full max-w-md max-h-[90vh] overflow-y-auto"
              onClick={e => e.stopPropagation()}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (document.getElementById('hof-save-btn') as HTMLButtonElement)?.click(); } }}>

              {/* Player header */}
              {eIsPlayer && (
                <>
                <div className="flex items-center gap-4 mb-3">
                  <div className="w-14 h-16 rounded-lg flex flex-col items-center justify-center flex-shrink-0" style={{ backgroundColor: theme.primary + '30', border: `2px solid ${theme.primary}60` }}>
                    <input type="number" className="w-10 text-center text-lg font-black text-white bg-transparent outline-none appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      value={editingHofEntry.shirt_number ?? ''} placeholder="?"
                      onChange={e => setEditingHofEntry({ ...editingHofEntry, shirt_number: e.target.value === '' ? null : Number(e.target.value) })} />
                  </div>
                  <div className="flex-1">
                    <input type="text" className="text-lg font-bold text-white bg-transparent outline-none border-b border-transparent hover:border-gray-700 focus:border-blue-500 transition-colors w-full"
                      value={editingHofEntry.player_name || ''} onChange={e => setEditingHofEntry({ ...editingHofEntry, player_name: e.target.value })} />
                    <div className="flex items-center gap-2 mt-1">
                      <select className="bg-transparent text-[10px] text-gray-400 outline-none border-none cursor-pointer"
                        value={editingHofEntry.position || ''} onChange={e => setEditingHofEntry({ ...editingHofEntry, position: e.target.value || null })}>
                        <option value="">No Position</option>
                        <option value="Goalkeeper">Goalkeeper</option>
                        <option value="Defender">Defender</option>
                        <option value="Midfielder">Midfielder</option>
                        <option value="Attacker">Attacker</option>
                      </select>
                    </div>
                  </div>
                </div>
                {/* Missing data alert */}
                {(editingHofEntry.shirt_number == null || !editingHofEntry.position) && (
                  <div className="mb-3 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[10px] text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-3 h-3" />
                    {editingHofEntry.shirt_number == null && !editingHofEntry.position && 'Missing shirt number and position'}
                    {editingHofEntry.shirt_number == null && editingHofEntry.position && 'Missing shirt number'}
                    {editingHofEntry.shirt_number != null && !editingHofEntry.position && 'Missing position'}
                  </div>
                )}

                {/* FM Stats (read-only) */}
                {hasFm && (
                  <div className="mb-4">
                    <p className="text-[10px] text-amber-400 uppercase tracking-wider mb-2 font-semibold flex items-center gap-1">
                      <Target className="w-3 h-3" /> FM Game Stats
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                        <div className="text-xs text-gray-500">Goals</div>
                        <div className="text-sm font-bold text-white">{editingHofEntry.fm_goals || 0}</div>
                      </div>
                      <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                        <div className="text-xs text-gray-500">Assists</div>
                        <div className="text-sm font-bold text-white">{editingHofEntry.fm_assists || 0}</div>
                      </div>
                      <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                        <div className="text-xs text-gray-500">Apps</div>
                        <div className="text-sm font-bold text-white">{editingHofEntry.fm_apps || 0}</div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Real-world stats (editable) */}
                <div className="mb-4">
                  <p className="text-[10px] text-emerald-400 uppercase tracking-wider mb-2 font-semibold flex items-center gap-1">
                    <Globe className="w-3 h-3" /> Real-World Stats
                  </p>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="text-[10px] text-gray-500 mb-1 block">Goals</label>
                      <input type="number" className={inputCls} value={editingHofEntry.rw_goals || ''} placeholder="0"
                        onChange={e => setEditingHofEntry({ ...editingHofEntry, rw_goals: Number(e.target.value) || 0 })} />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 mb-1 block">Assists</label>
                      <input type="number" className={inputCls} value={editingHofEntry.rw_assists || ''} placeholder="0"
                        onChange={e => setEditingHofEntry({ ...editingHofEntry, rw_assists: Number(e.target.value) || 0 })} />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 mb-1 block">Appearances</label>
                      <input type="number" className={inputCls} value={editingHofEntry.rw_apps || ''} placeholder="0"
                        onChange={e => setEditingHofEntry({ ...editingHofEntry, rw_apps: Number(e.target.value) || 0 })} />
                    </div>
                  </div>
                </div>

                {/* Totals */}
                {hasFm && (editingHofEntry.rw_goals > 0 || editingHofEntry.rw_assists > 0 || editingHofEntry.rw_apps > 0) && (
                  <div className="mb-4 bg-[#0a0a15] rounded-lg p-3 border border-gray-800/30">
                    <p className="text-[10px] text-gray-400 uppercase tracking-wider mb-1.5 font-semibold">Total (FM + Real-World)</p>
                    <div className="flex gap-4 text-sm">
                      {(editingHofEntry.fm_goals + editingHofEntry.rw_goals > 0) && <span className="text-white"><span className="text-gray-500">Goals:</span> <span className="font-bold">{editingHofEntry.fm_goals + editingHofEntry.rw_goals}</span></span>}
                      {(editingHofEntry.fm_assists + editingHofEntry.rw_assists > 0) && <span className="text-white"><span className="text-gray-500">Assists:</span> <span className="font-bold">{editingHofEntry.fm_assists + editingHofEntry.rw_assists}</span></span>}
                      {(editingHofEntry.fm_apps + editingHofEntry.rw_apps > 0) && <span className="text-white"><span className="text-gray-500">Apps:</span> <span className="font-bold">{editingHofEntry.fm_apps + editingHofEntry.rw_apps}</span></span>}
                    </div>
                  </div>
                )}

                {/* Legend toggle */}
                <div className="mb-4">
                  <button
                    onClick={() => setEditingHofEntry({ ...editingHofEntry, _is_legend: !editingHofEntry._is_legend })}
                    className={cn("w-full flex items-center justify-between px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors",
                      editingHofEntry._is_legend
                        ? "border-amber-500/50 bg-amber-500/10 text-amber-400"
                        : "border-gray-700 bg-[#0a0a15] text-gray-500 hover:text-gray-300 hover:border-gray-600"
                    )}>
                    <span className="flex items-center gap-2">
                      <Award className="w-4 h-4" />
                      {editingHofEntry._is_legend ? 'Club Legend' : 'Mark as Legend'}
                    </span>
                    {editingHofEntry._is_legend && <span className="text-amber-500 text-xs">✓</span>}
                  </button>
                </div>

                {/* Retired toggle */}
                <div className="mb-4">
                  <button
                    onClick={() => setEditingHofEntry({ ...editingHofEntry, retired: !editingHofEntry.retired })}
                    className={cn("w-full flex items-center justify-between px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors",
                      editingHofEntry.retired
                        ? "border-gray-500/50 bg-gray-500/10 text-gray-400"
                        : "border-gray-700 bg-[#0a0a15] text-gray-500 hover:text-gray-300 hover:border-gray-600"
                    )}>
                    <span className="flex items-center gap-2">
                      <Lock className="w-4 h-4" />
                      {editingHofEntry.retired ? 'Retired (no new data)' : 'Mark as Retired'}
                    </span>
                    {editingHofEntry.retired && <span className="text-gray-400 text-xs">✓</span>}
                  </button>
                </div>

                {/* Split / Merge Player */}
                {hasFm && (
                  <div className="mb-4 flex gap-2">
                    <button
                      onClick={() => {
                        if (!hofSplitMode) {
                          if (hofPlayerMatches === null) {
                            setHofPlayerMatchesLoading(true);
                            fetch(`/api/player-matches/${encodeURIComponent(editingHofEntry.player_name)}`)
                              .then(r => r.json()).then(data => { setHofPlayerMatches(data.matches || []); })
                              .catch(() => setHofPlayerMatches([]))
                              .finally(() => setHofPlayerMatchesLoading(false));
                          }
                          setHofSplitMode(true); setHofSplitSelected(new Set()); setHofSplitNewName('');
                        } else {
                          setHofSplitMode(false);
                        }
                      }}
                      className={cn("flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors",
                        hofSplitMode
                          ? "border-blue-500/50 bg-blue-500/10 text-blue-400"
                          : "border-gray-700 bg-[#0a0a15] text-gray-500 hover:text-gray-300 hover:border-gray-600"
                      )}>
                      <GitBranch className="w-4 h-4" />
                      {hofSplitMode ? 'Cancel Split' : 'Split Player'}
                    </button>
                    <button
                      onClick={() => {
                        setConfirmModal({
                          title: 'Merge Player',
                          message: `Enter the name of the player to merge INTO "${editingHofEntry.player_name}" (all their matches will be moved here):`,
                          confirmLabel: 'Merge',
                          inputPlaceholder: 'Player name',
                          inputValue: '',
                          onConfirm: (mergeName) => {
                            if (!mergeName?.trim()) { setConfirmModal(null); return; }
                            const sourceName = mergeName.trim();
                            setConfirmModal(null);
                            setNotificationModal({
                              title: 'Confirm Merge',
                              message: `Merge all matches from "${sourceName}" into "${editingHofEntry.player_name}"?`,
                              type: 'warning',
                              showCancel: true,
                              confirmLabel: 'Merge',
                              onConfirm: () => {
                                setNotificationModal(null);
                                fetch('/api/player-merge', {
                                  method: 'POST', headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ sourcePlayerName: sourceName, targetPlayerName: editingHofEntry.player_name }),
                                }).then(r => r.json()).then(data => {
                                  if (data.success) {
                                    setEditingHofEntry(null);
                                    fetchHallOfFame(editingHofEntry.team_name || hallOfFameData?.teamName);
                                    if (selectedSeason) fetchSeasonStats(selectedSeason.id, selectedCompetition);
                                    setNotificationModal({ title: 'Merged', message: `All matches from "${sourceName}" merged into "${editingHofEntry.player_name}"`, type: 'success' });
                                  } else {
                                    setNotificationModal({ title: 'Error', message: data.error || 'Merge failed', type: 'error' });
                                  }
                                });
                              },
                            });
                          },
                        });
                      }}
                      className="flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors border-gray-700 bg-[#0a0a15] text-gray-500 hover:text-gray-300 hover:border-gray-600"
                    >
                      <Users className="w-4 h-4" /> Merge Player
                    </button>
                  </div>
                )}

                {/* Detail / description */}
                <div className="mb-4">
                  <label className="text-[10px] text-gray-500 uppercase mb-1 block">Details / Description</label>
                  <input type="text" className={inputCls} value={editingHofEntry.detail || ''} placeholder="e.g. Club legend, top scorer 2020-2024"
                    onChange={e => setEditingHofEntry({ ...editingHofEntry, detail: e.target.value })} />
                </div>

                {/* Match History */}
                {hasFm && (
                  <div className="mb-4">
                    {hofPlayerMatches === null ? (
                      <button
                        disabled={hofPlayerMatchesLoading}
                        onClick={async () => {
                          setHofPlayerMatchesLoading(true);
                          try {
                            const res = await fetch(`/api/player-matches/${encodeURIComponent(editingHofEntry.player_name)}`);
                            const data = await res.json();
                            setHofPlayerMatches(data.matches || []);
                          } catch { setHofPlayerMatches([]); }
                          finally { setHofPlayerMatchesLoading(false); }
                        }}
                        className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-gray-700 bg-[#0a0a15] text-gray-400 hover:text-white hover:border-gray-500 text-sm font-medium transition-colors"
                      >
                        {hofPlayerMatchesLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                        {hofPlayerMatchesLoading ? 'Loading...' : 'Show Match History'}
                      </button>
                    ) : (
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <p className="text-[10px] text-gray-400 uppercase tracking-wider font-semibold">Match History ({hofPlayerMatches.length})</p>
                            <div className="flex gap-0.5">
                              <button onClick={() => setHofMatchSort('date')} className={cn("text-[8px] px-1 py-0.5 rounded", hofMatchSort === 'date' ? 'bg-gray-600 text-white' : 'text-gray-600 hover:text-gray-400')}>Date</button>
                              <button onClick={() => setHofMatchSort('season')} className={cn("text-[8px] px-1 py-0.5 rounded", hofMatchSort === 'season' ? 'bg-gray-600 text-white' : 'text-gray-600 hover:text-gray-400')}>Season</button>
                            </div>
                          </div>
                          <div className="flex gap-2">
                            {!hofSplitMode && hofPlayerMatches.length > 0 && (
                              <button onClick={() => { setHofSplitMode(true); setHofSplitSelected(new Set()); setHofSplitNewName(''); }}
                                className="text-[10px] text-blue-400 hover:text-blue-300">Split Player</button>
                            )}
                            {hofSplitMode && (
                              <button onClick={() => setHofSplitMode(false)}
                                className="text-[10px] text-gray-500 hover:text-white">Cancel Split</button>
                            )}
                            <button onClick={() => { setHofPlayerMatches(null); setHofSplitMode(false); }} className="text-[10px] text-gray-500 hover:text-white">Hide</button>
                          </div>
                        </div>

                        {/* Split mode header */}
                        {hofSplitMode && (
                          <div className="mb-2 p-2.5 rounded-lg border border-blue-500/30 bg-blue-500/5">
                            <p className="text-[10px] text-blue-300 mb-2">Select the matches that belong to the OTHER player, then enter their name:</p>
                            <div className="flex gap-2">
                              <input type="text" placeholder="New player name (e.g. D. Stoinov)"
                                className="flex-1 bg-[#0a0a15] border border-gray-700 text-white rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                                value={hofSplitNewName} onChange={e => setHofSplitNewName(e.target.value)} />
                              <button
                                disabled={!hofSplitNewName.trim() || hofSplitSelected.size === 0}
                                onClick={() => {
                                  setNotificationModal({
                                    title: 'Confirm Split',
                                    message: `Move ${hofSplitSelected.size} matches to "${hofSplitNewName.trim()}"?`,
                                    type: 'warning',
                                    showCancel: true,
                                    confirmLabel: 'Split',
                                    onConfirm: async () => {
                                      setNotificationModal(null);
                                      const res = await fetch('/api/player-split', {
                                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({
                                          originalPlayerName: editingHofEntry.player_name,
                                          newPlayerName: hofSplitNewName.trim(),
                                          matchIdsToMove: Array.from(hofSplitSelected),
                                        }),
                                      });
                                      const data = await res.json();
                                      if (data.success) {
                                        setHofSplitMode(false);
                                        setHofPlayerMatches(null);
                                        setEditingHofEntry(null);
                                        const teamName = hallOfFameData?.teamName;
                                        if (teamName) await fetchHallOfFame(teamName);
                                        setNotificationModal({ title: 'Split Complete', message: `Moved ${data.movedCount} matches to "${hofSplitNewName.trim()}"`, type: 'success' });
                                      } else {
                                        setNotificationModal({ title: 'Error', message: data.error || 'Split failed', type: 'error' });
                                      }
                                    },
                                  });
                                }}
                                className="px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 transition-colors"
                              >Split ({hofSplitSelected.size})</button>
                            </div>
                          </div>
                        )}

                        <div className="max-h-[30vh] overflow-y-auto rounded-lg border border-gray-800 divide-y divide-gray-800/50">
                          {[...hofPlayerMatches].sort((a: any, b: any) => {
                            if (hofMatchSort === 'season') return (a.season_name || '').localeCompare(b.season_name || '') || (a.match_date || '').localeCompare(b.match_date || '');
                            return 0; // default is already sorted by date desc
                          }).map((m: any, i: number) => {
                            const isWin = m.goals_for > m.goals_against;
                            const isDraw = m.goals_for === m.goals_against;
                            const resultColor = isWin ? 'text-emerald-400' : isDraw ? 'text-gray-400' : 'text-rose-400';
                            const isSelected = hofSplitSelected.has(m.id);
                            return (
                              <div key={i}
                                className={cn("px-3 py-2 bg-[#0a0a15] transition-colors", hofSplitMode ? "cursor-pointer" : "hover:bg-gray-800/30", isSelected && "bg-blue-500/15 border-l-2 border-l-blue-400")}
                                onClick={hofSplitMode ? () => {
                                  const next = new Set(hofSplitSelected);
                                  if (next.has(m.id)) next.delete(m.id); else next.add(m.id);
                                  setHofSplitSelected(next);
                                } : undefined}>
                                <div className="flex items-center justify-between">
                                  {hofSplitMode && (
                                    <div className={cn("w-4 h-4 rounded border mr-2 flex-shrink-0 flex items-center justify-center text-[10px]",
                                      isSelected ? "bg-blue-500 border-blue-400 text-white" : "border-gray-600"
                                    )}>{isSelected && '✓'}</div>
                                  )}
                                  <div className="flex-1 min-w-0">
                                    <p className="text-xs text-white font-medium truncate">
                                      vs {m.opponent} <span className={cn("font-bold", resultColor)}>{m.goals_for}-{m.goals_against}</span>
                                    </p>
                                    <p className="text-[9px] text-gray-500">{m.season_name} · {m.competition || ''} {m.match_date ? `· ${m.match_date}` : ''}</p>
                                  </div>
                                  <div className="flex gap-2 text-[10px] flex-shrink-0 ml-2">
                                    {m.goals > 0 && <span className="text-emerald-400 font-bold">{m.goals}G</span>}
                                    {m.assists > 0 && <span className="text-blue-400 font-bold">{m.assists}A</span>}
                                    {m.rating > 0 && <span className="text-amber-400">★{Number(m.rating).toFixed(1)}</span>}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                          {hofPlayerMatches.length === 0 && (
                            <div className="px-3 py-4 text-center text-gray-500 text-xs">No matches found</div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                </>
              )}

              {/* Trophy edit */}
              {eIsTrophy && (
                <div className="space-y-3 mb-4">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2"><Edit2 className="w-4 h-4 text-blue-400" /> Edit Trophy</h3>
                  <div>
                    <label className="text-[10px] text-gray-500 uppercase mb-1 block">Season / Year</label>
                    <input type="text" className={inputCls} value={editingHofEntry.detail || ''} onChange={e => setEditingHofEntry({ ...editingHofEntry, detail: e.target.value })} />
                  </div>
                </div>
              )}

              {/* Record edit */}
              {eIsRecord && (
                <div className="space-y-3 mb-4">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2"><Edit2 className="w-4 h-4 text-blue-400" /> Edit Record</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[10px] text-gray-500 uppercase mb-1 block">Description</label>
                      <input type="text" className={inputCls} value={editingHofEntry.value || ''} onChange={e => setEditingHofEntry({ ...editingHofEntry, value: e.target.value })} />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 uppercase mb-1 block">Value</label>
                      <input type="number" className={inputCls} value={editingHofEntry.numeric_value || ''} onChange={e => setEditingHofEntry({ ...editingHofEntry, numeric_value: Number(e.target.value) || 0 })} />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 uppercase mb-1 block">Season</label>
                      <input type="text" className={inputCls} value={editingHofEntry.detail || ''} onChange={e => setEditingHofEntry({ ...editingHofEntry, detail: e.target.value })} />
                    </div>
                  </div>
                </div>
              )}

              {/* Action buttons */}
              <div className="flex justify-between">
                {eIsPlayer && (editingHofEntry._scorer_id || editingHofEntry._apps_id || editingHofEntry._assist_id || editingHofEntry._legend_id) && (
                  <button
                    onClick={() => {
                      setNotificationModal({
                        title: 'Delete Player',
                        message: 'Delete this player from Hall of Fame? All their entries will be removed.',
                        type: 'warning',
                        showCancel: true,
                        confirmLabel: 'Delete',
                        onConfirm: async () => {
                          setNotificationModal(null);
                          const idsToDelete = [editingHofEntry._scorer_id, editingHofEntry._apps_id, editingHofEntry._assist_id, editingHofEntry._legend_id].filter(Boolean);
                          for (const id of idsToDelete) {
                            await fetch(`/api/hall-of-fame/${id}`, { method: 'DELETE' });
                          }
                          setEditingHofEntry(null);
                          await fetchHallOfFame(editingHofEntry.team_name || hallOfFameData?.teamName);
                        },
                      });
                    }}
                    className="px-3 py-1.5 text-sm text-rose-400 hover:text-rose-300 transition-colors"
                  >Delete</button>
                )}
                <div className="flex gap-2 ml-auto">
                <button onClick={() => setEditingHofEntry(null)} className="px-3 py-1.5 text-sm text-gray-500 hover:text-white transition-colors">Cancel</button>
                <button
                  className="px-4 py-1.5 rounded-lg text-sm font-medium text-white transition-colors"
                  style={{ backgroundColor: theme.primary }}
                  onClick={async () => {
                    const teamName = editingHofEntry.team_name || hallOfFameData?.teamName;
                    const playerName = editingHofEntry.player_name;
                    const shirtNum = editingHofEntry.shirt_number;

                    if (eIsPlayer) {
                      // Rename / update position / sync shirt number via unified endpoint
                      const origName = editingHofEntry._original_name || playerName;
                      const nameChanged = playerName !== origName;
                      // Always update player name/position/shirt via rename endpoint
                      try {
                        const renameRes = await fetch('/api/player-rename', {
                          method: 'POST', headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            oldName: origName,
                            newName: nameChanged ? playerName : undefined,
                            position: editingHofEntry.position,
                            shirtNumber: shirtNum,
                            retired: editingHofEntry.retired,
                          }),
                        });
                        if (!renameRes.ok && nameChanged) {
                          const err = await renameRes.json();
                          setNotificationModal({ title: 'Error', message: err.error || 'Failed to rename player', type: 'error' });
                          return;
                        }
                      } catch (_) {}
                      // Save real-world stats as separate DB entries per category
                      const statsToSave = [
                        { cat: 'top_scorer', val: editingHofEntry.rw_goals || 0, id: editingHofEntry._scorer_id, label: 'goals' },
                        { cat: 'top_assister', val: editingHofEntry.rw_assists || 0, id: editingHofEntry._assist_id, label: 'assists' },
                        { cat: 'most_appearances', val: editingHofEntry.rw_apps || 0, id: editingHofEntry._apps_id, label: 'appearances' },
                      ];
                      let anySaved = false;
                      for (const stat of statsToSave) {
                        if (stat.val > 0 || stat.id) {
                          anySaved = true;
                          if (stat.id) {
                            await fetch(`/api/hall-of-fame/${stat.id}`, {
                              method: 'PUT', headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                category: stat.cat,
                                playerName,
                                value: `${stat.val} ${stat.label}`,
                                numericValue: stat.val,
                                detail: editingHofEntry.detail || null,
                                shirtNumber: shirtNum,
                              }),
                            });
                          } else if (stat.val > 0) {
                            await fetch(`/api/hall-of-fame/${encodeURIComponent(teamName)}`, {
                              method: 'POST', headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                category: stat.cat,
                                playerName,
                                value: `${stat.val} ${stat.label}`,
                                numericValue: stat.val,
                                detail: editingHofEntry.detail || null,
                                shirtNumber: shirtNum,
                                isFromFm: false,
                              }),
                            });
                          }
                        }
                      }
                      // If nothing was saved but shirt number is set, create a placeholder entry to store it
                      if (!anySaved && !editingHofEntry._is_legend && !editingHofEntry._legend_id && shirtNum != null) {
                        await fetch(`/api/hall-of-fame/${encodeURIComponent(teamName)}`, {
                          method: 'POST', headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            category: 'most_appearances', playerName, value: '0 appearances',
                            numericValue: 0, detail: editingHofEntry.detail || null, shirtNumber: shirtNum, isFromFm: false,
                          }),
                        });
                      }
                      // Save/create/delete legend entry
                      if (editingHofEntry._is_legend) {
                        if (editingHofEntry._legend_id) {
                          await fetch(`/api/hall-of-fame/${editingHofEntry._legend_id}`, {
                            method: 'PUT', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              category: 'legend', playerName, value: 'Club Legend',
                              numericValue: 0, detail: editingHofEntry.detail || null, shirtNumber: shirtNum,
                            }),
                          });
                        } else {
                          await fetch(`/api/hall-of-fame/${encodeURIComponent(teamName)}`, {
                            method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              category: 'legend', playerName, value: 'Club Legend',
                              numericValue: 0, detail: editingHofEntry.detail || null, shirtNumber: shirtNum, isFromFm: false,
                            }),
                          });
                        }
                      } else if (editingHofEntry._legend_id) {
                        // Remove legend status
                        await fetch(`/api/hall-of-fame/${editingHofEntry._legend_id}`, { method: 'DELETE' });
                      }
                    } else if (eIsTrophy) {
                      // Trophy: just update detail (season)
                      const trophyValue = { trophy_league: "Ligat Ha'Al", trophy_cup: 'State Cup', trophy_toto: 'Toto Cup', trophy_super: 'Super Cup' }[eCat] || eCat;
                      if (editingHofEntry.id) {
                        await fetch(`/api/hall-of-fame/${editingHofEntry.id}`, {
                          method: 'PUT', headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ category: eCat, playerName: null, value: trophyValue, numericValue: 0, detail: editingHofEntry.detail, shirtNumber: null }),
                        });
                      }
                    } else if (eIsRecord) {
                      if (editingHofEntry.id) {
                        await fetch(`/api/hall-of-fame/${editingHofEntry.id}`, {
                          method: 'PUT', headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ category: 'record', playerName: null, value: editingHofEntry.value, numericValue: editingHofEntry.numeric_value || 0, detail: editingHofEntry.detail, shirtNumber: null }),
                        });
                      }
                    }
                    setEditingHofEntry(null);
                    await fetchHallOfFame(teamName);
                    // Also refresh team overview so home page shows updated data
                    if (teamOverviewData) fetchTeamOverview();
                    setNotificationModal({ title: 'Saved', message: 'Player data saved!', type: 'success' });
                  }}
                id="hof-save-btn">Save</button>
                </div>
              </div>
            </div>
          </div>
          );
        })()}

        {/* Hall of Fame Loading */}
        {!selectedSeason && showHallOfFame && !hallOfFameData && loadingHallOfFame && (
          <div className="flex items-center justify-center py-20">
            <RefreshCw className="w-8 h-8 text-gray-500 animate-spin" />
          </div>
        )}

        {/* Team Home Page - All-Time Stats */}
        {!selectedSeason && !showHallOfFame && teamOverviewData && (
          <div className="flex flex-col gap-4 sm:gap-6">
            {/* Team Name Header */}
            <div className="text-center py-4">
              <h2 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight">
                {TEAM_ENGLISH_NAMES[teamOverviewData.teamName] || teamOverviewData.teamName}
              </h2>
              <p className="text-sm sm:text-base font-medium mt-2" style={{ color: homeCompetitionFilter !== 'All' ? getCompetitionTheme(homeCompetitionFilter).accent : theme.primary }}>
                {homeCompetitionFilter !== 'All' ? homeCompetitionFilter : 'All Stats'}
              </p>
              <span className="text-xs text-gray-500">{teamOverviewData.totalSeasons} seasons tracked</span>
            </div>

            {/* Overall Record */}
            <div id="home-record" style={homeSectionStyle('home-record')} className="grid grid-cols-4 gap-2 sm:gap-3">
              <button className="bg-[#12121c] rounded-xl border border-gray-800 p-3 sm:p-4 text-center hover:border-gray-600 transition-colors"
                onClick={() => setStatDetailModal({ label: 'Matches Played', statKey: '__basic_matches', higherIsBetter: true })}>
                <p className="text-[10px] sm:text-xs text-gray-400 font-semibold uppercase mb-1">Played</p>
                <p className="text-xl sm:text-2xl font-bold text-white">{teamOverviewData.record.totalMatches}</p>
              </button>
              <button className="bg-emerald-500/10 rounded-xl border border-emerald-500/20 p-3 sm:p-4 text-center hover:border-emerald-500/40 transition-colors"
                onClick={() => setStatDetailModal({ label: 'Wins', statKey: '__basic_wins', higherIsBetter: true })}>
                <p className="text-[10px] sm:text-xs text-emerald-500 font-semibold uppercase mb-1">Wins</p>
                <p className="text-xl sm:text-2xl font-bold text-emerald-400">{teamOverviewData.record.wins}</p>
              </button>
              <button className="bg-gray-500/10 rounded-xl border border-gray-600/20 p-3 sm:p-4 text-center hover:border-gray-500/40 transition-colors"
                onClick={() => setStatDetailModal({ label: 'Draws', statKey: '__basic_draws', higherIsBetter: false })}>
                <p className="text-[10px] sm:text-xs text-gray-400 font-semibold uppercase mb-1">Draws</p>
                <p className="text-xl sm:text-2xl font-bold text-gray-300">{teamOverviewData.record.draws}</p>
              </button>
              <button className="bg-rose-500/10 rounded-xl border border-rose-500/20 p-3 sm:p-4 text-center hover:border-rose-500/40 transition-colors"
                onClick={() => setStatDetailModal({ label: 'Losses', statKey: '__basic_losses', higherIsBetter: false })}>
                <p className="text-[10px] sm:text-xs text-rose-500 font-semibold uppercase mb-1">Losses</p>
                <p className="text-xl sm:text-2xl font-bold text-rose-400">{teamOverviewData.record.losses}</p>
              </button>
            </div>

            {/* Goals & Win Rate */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
              <button className="bg-[#12121c] rounded-xl border border-gray-800 p-3 sm:p-4 text-center hover:border-gray-600 transition-colors"
                onClick={() => setStatDetailModal({ label: 'Goals Scored', statKey: '__basic_goalsFor', higherIsBetter: true })}>
                <p className="text-[10px] sm:text-xs text-gray-400 font-semibold uppercase mb-1">Goals Scored</p>
                <p className="text-xl sm:text-2xl font-bold text-white">{teamOverviewData.record.goalsFor}</p>
                <p className="text-[10px] text-gray-600">{(teamOverviewData.record.goalsFor / teamOverviewData.record.totalMatches).toFixed(2)}/match</p>
              </button>
              <button className="bg-[#12121c] rounded-xl border border-gray-800 p-3 sm:p-4 text-center hover:border-gray-600 transition-colors"
                onClick={() => setStatDetailModal({ label: 'Goals Against', statKey: '__basic_goalsAgainst', higherIsBetter: false })}>
                <p className="text-[10px] sm:text-xs text-gray-400 font-semibold uppercase mb-1">Goals Against</p>
                <p className="text-xl sm:text-2xl font-bold text-white">{teamOverviewData.record.goalsAgainst}</p>
                <p className="text-[10px] text-gray-600">{(teamOverviewData.record.goalsAgainst / teamOverviewData.record.totalMatches).toFixed(2)}/match</p>
              </button>
              <button className="bg-[#12121c] rounded-xl border border-gray-800 p-3 sm:p-4 text-center hover:border-gray-600 transition-colors"
                onClick={() => setStatDetailModal({ label: 'Clean Sheets', statKey: '__basic_cleanSheets', higherIsBetter: true })}>
                <p className="text-[10px] sm:text-xs text-gray-400 font-semibold uppercase mb-1">Clean Sheets</p>
                <p className="text-xl sm:text-2xl font-bold text-white">{teamOverviewData.record.cleanSheets}</p>
              </button>
              <button className="rounded-xl border p-3 sm:p-4 text-center transition-colors"
                style={{ backgroundColor: theme.primary + '15', borderColor: theme.primary + '30' }}
                onClick={() => setStatDetailModal({ label: 'Win Rate', statKey: '__basic_winRate', unit: '%', higherIsBetter: true })}>
                <p className="text-[10px] sm:text-xs font-semibold uppercase mb-1" style={{ color: theme.primary }}>Win Rate</p>
                <p className="text-xl sm:text-2xl font-bold" style={{ color: theme.primary }}>{teamOverviewData.record.winRate.toFixed(1)}%</p>
              </button>
            </div>

            {/* Advanced Stats */}
            {teamOverviewData.stats.advancedMatchCount > 0 && (
            <div id="home-advanced" style={homeSectionStyle('home-advanced')} className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
              <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1 font-semibold">
                <Activity className="w-3.5 h-3.5" /> Advanced Stats (Averages)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { label: 'Possession', value: teamOverviewData.stats.avgPossession > 0 ? `${teamOverviewData.stats.avgPossession.toFixed(1)}%` : '-', statKey: 'possession', unit: '%', higherIsBetter: true },
                  { label: 'xG', value: teamOverviewData.stats.avgXg > 0 ? teamOverviewData.stats.avgXg.toFixed(2) : '-', statKey: 'xg', higherIsBetter: true },
                  { label: 'OPPDA', value: teamOverviewData.stats.avgOppda > 0 ? teamOverviewData.stats.avgOppda.toFixed(2) : '-', subtitle: 'lower is better', statKey: 'oppda', higherIsBetter: false },
                  { label: 'Shot Conversion', value: teamOverviewData.stats.shotConversion > 0 ? `${teamOverviewData.stats.shotConversion.toFixed(1)}%` : '-', statKey: 'shotConversion', unit: '%', higherIsBetter: true },
                  { label: 'Shots on Target', value: teamOverviewData.stats.shotsOnTargetPct > 0 ? `${teamOverviewData.stats.shotsOnTargetPct.toFixed(1)}%` : '-', subtitle: teamOverviewData.stats.totalShots ? `${teamOverviewData.stats.totalShotsOnTarget}/${teamOverviewData.stats.totalShots}` : undefined, statKey: 'shotsOnTargetPct', unit: '%', higherIsBetter: true },
                  { label: 'Pass Accuracy', value: teamOverviewData.stats.avgPassAccuracy > 0 ? `${teamOverviewData.stats.avgPassAccuracy.toFixed(1)}%` : '-', statKey: 'passAccuracy', unit: '%', higherIsBetter: true },
                  { label: 'Crossing Accuracy', value: teamOverviewData.stats.crossingAccuracy > 0 ? `${teamOverviewData.stats.crossingAccuracy.toFixed(1)}%` : '-', subtitle: teamOverviewData.stats.totalCrossesTotal ? `${teamOverviewData.stats.totalCrossesCompleted}/${teamOverviewData.stats.totalCrossesTotal}` : undefined, statKey: 'crossingAccuracy', unit: '%', higherIsBetter: true },
                  { label: 'Shots/Match', value: teamOverviewData.stats.advancedMatchCount > 0 ? (teamOverviewData.stats.totalShots / teamOverviewData.stats.advancedMatchCount).toFixed(1) : '-', statKey: 'shotsPerMatch', higherIsBetter: true },
                  { label: 'On Target/Match', value: teamOverviewData.stats.advancedMatchCount > 0 ? (teamOverviewData.stats.totalShotsOnTarget / teamOverviewData.stats.advancedMatchCount).toFixed(1) : '-', statKey: 'shotsOnTargetPerMatch', higherIsBetter: true },
                  { label: 'Corners/Match', value: teamOverviewData.stats.countCorners > 0 ? (teamOverviewData.stats.totalCorners / teamOverviewData.stats.countCorners).toFixed(1) : '-', statKey: 'cornersPerMatch', higherIsBetter: true },
                  { label: 'Clear Cut Chances', value: teamOverviewData.stats.countClearCutChances > 0 ? (teamOverviewData.stats.totalClearCutChances / teamOverviewData.stats.countClearCutChances).toFixed(1) : '-', subtitle: 'per match avg', statKey: 'clearCutChancesPerMatch', higherIsBetter: true },
                  { label: 'Final Third Passes', value: teamOverviewData.stats.totalFinalThirdPasses > 0 ? (teamOverviewData.stats.totalFinalThirdPasses / teamOverviewData.stats.advancedMatchCount).toFixed(1) : '-', subtitle: 'per match avg', statKey: 'finalThirdPassesPerMatch', higherIsBetter: true },
                  { label: 'Fouls/Match', value: teamOverviewData.stats.advancedMatchCount > 0 ? (teamOverviewData.stats.totalFouls / teamOverviewData.stats.advancedMatchCount).toFixed(1) : '-', subtitle: 'lower is better', statKey: 'foulsPerMatch', higherIsBetter: false },
                  { label: 'Offsides/Match', value: teamOverviewData.stats.advancedMatchCount > 0 ? (teamOverviewData.stats.totalOffsides / teamOverviewData.stats.advancedMatchCount).toFixed(1) : '-', subtitle: 'lower is better', statKey: 'offsidesPerMatch', higherIsBetter: false },
                  { label: 'Woodwork/Match', value: teamOverviewData.stats.countWoodwork > 0 ? (teamOverviewData.stats.totalWoodwork / teamOverviewData.stats.countWoodwork).toFixed(1) : '-', statKey: 'woodworkPerMatch', higherIsBetter: true },
                  { label: 'Penalties', value: `${teamOverviewData.stats.totalPenaltiesScored}/${teamOverviewData.stats.totalPenaltiesWon}`, subtitle: 'scored / won', statKey: 'penaltiesScored', higherIsBetter: true },
                  { label: 'Own Goals', value: teamOverviewData.stats.totalOwnGoals || 0, subtitle: 'opponent o.g.', statKey: 'ownGoals', higherIsBetter: true },
                ].filter(s => s.value !== '-' && s.value !== '0').map((s: any) => (
                  <div key={s.label}
                    className={cn("bg-[#0a0a15] rounded-lg p-2.5 text-center border border-gray-800/30", s.statKey && "hover:border-gray-600 cursor-pointer transition-colors")}
                    onClick={s.statKey ? () => setStatDetailModal({ label: s.label, statKey: s.statKey, unit: s.unit, higherIsBetter: s.higherIsBetter }) : undefined}
                  >
                    <div className="text-[9px] text-gray-500 uppercase tracking-wider">{s.label}</div>
                    <div className="text-sm font-bold text-white">{s.value}</div>
                    {s.subtitle && <div className="text-[8px] text-gray-600 mt-0.5">{s.subtitle}</div>}
                  </div>
                ))}
              </div>
            </div>
            )}

            {/* Trophies - Summary by Competition */}
            <div id="home-trophies" style={homeSectionStyle('home-trophies')} className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
              <div
                className="flex items-center justify-between cursor-pointer"
                onClick={() => setTrophySectionExpanded(!trophySectionExpanded)}
              >
                <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider flex items-center gap-1 font-semibold">
                  <Trophy className="w-3.5 h-3.5 text-amber-400" /> Trophies & Achievements
                </p>
                <div className="flex items-center gap-2">
                  {teamOverviewData.trophies.filter((t: any) => t.result === 'winner' || t.result === 'position-1').length > 0 && (
                    <span className="text-amber-400 font-bold text-lg">{teamOverviewData.trophies.filter((t: any) => t.result === 'winner' || t.result === 'position-1').length} <span className="text-xs font-normal text-amber-500/60">titles</span></span>
                  )}
                  <ChevronDown className={cn("w-4 h-4 text-gray-500 transition-transform", trophySectionExpanded && "rotate-180")} />
                </div>
              </div>

              {/* Trophy summary by competition - always visible */}
              {teamOverviewData.trophies.length > 0 && (() => {
                const grouped: Record<string, { winners: number; runnerUps: number; others: number; trophies: any[]; bestResult: string }> = {};
                teamOverviewData.trophies.forEach((t: any) => {
                  if (!grouped[t.competition]) grouped[t.competition] = { winners: 0, runnerUps: 0, others: 0, trophies: [], bestResult: t.result };
                  grouped[t.competition].trophies.push(t);
                  // Track best result for cup competitions
                  const currentRank = CUP_RESULT_RANK[grouped[t.competition].bestResult] ?? 99;
                  const newRank = CUP_RESULT_RANK[t.result] ?? 99;
                  if (newRank < currentRank) grouped[t.competition].bestResult = t.result;
                  if (t.result === 'winner' || t.result === 'position-1') grouped[t.competition].winners++;
                  else if (t.result === 'runner-up' || t.result === 'position-2') grouped[t.competition].runnerUps++;
                  else grouped[t.competition].others++;
                });
                const isLeague = (comp: string) => LEAGUE_COMPETITIONS.has(comp);
                return (
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">
                    {Object.entries(grouped).sort(([,a], [,b]) => b.winners - a.winners || b.runnerUps - a.runnerUps).map(([comp, data]) => {
                      const isExpanded = expandedTrophyComp === comp;
                      const sortedTrophies = [...data.trophies].sort((a: any, b: any) => (a.season_name || '').localeCompare(b.season_name || ''));
                      return (
                      <div key={comp} className={cn("rounded-lg border overflow-hidden",
                        data.winners > 0 ? "bg-amber-500/10 border-amber-500/30" : "bg-[#0f0f1a] border-gray-800/50"
                      )}>
                        <button
                          type="button"
                          className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-white/5 transition-colors text-left cursor-pointer"
                          onClick={() => setExpandedTrophyComp(isExpanded ? null : comp)}
                        >
                          <div className={cn("text-sm font-bold flex-1 truncate", getCompetitionTheme(comp).color)}>{comp}</div>
                          <div className="flex items-center gap-1.5 flex-shrink-0">
                            {isLeague(comp) ? (
                              <>
                                {data.winners > 0 && <span className="text-amber-400 text-xs font-bold flex items-center gap-0.5">{data.winners}x <Trophy className="w-3 h-3" /></span>}
                                {data.runnerUps > 0 && <span className="text-gray-400 text-xs flex items-center gap-0.5">{data.runnerUps}x <Medal className="w-3 h-3" /></span>}
                                {data.others > 0 && <span className="text-gray-500 text-xs">{data.others}x</span>}
                              </>
                            ) : (
                              <>
                                {data.winners > 0 ? (
                                  <span className="text-amber-400 text-xs font-bold flex items-center gap-0.5">{data.winners}x <Trophy className="w-3 h-3" /></span>
                                ) : (() => {
                                  const bestPos = data.bestResult?.startsWith('position-') ? data.bestResult.split('-')[1] : null;
                                  return (
                                    <span className="text-gray-400 text-xs font-medium flex items-center gap-1">
                                      {bestPos ? (
                                        <><Medal className={cn("w-3 h-3", bestPos === '2' ? 'text-gray-300' : bestPos === '3' ? 'text-orange-400' : 'text-gray-500')} /> #{bestPos}</>
                                      ) : data.bestResult === 'runner-up' ? (
                                        <><Medal className="w-3 h-3 text-gray-300" /> Runner-up</>
                                      ) : (
                                        <><Medal className="w-3 h-3 text-gray-500" /> {CUP_RESULT_LABEL[data.bestResult] || data.bestResult.replace(/-/g, ' ')}</>
                                      )}
                                    </span>
                                  );
                                })()}
                              </>
                            )}
                            <ChevronDown className={cn("w-3.5 h-3.5 text-gray-500 transition-transform ml-1", isExpanded && "rotate-180")} />
                          </div>
                        </button>
                        <AnimatePresence>
                          {isExpanded && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              className="overflow-hidden border-t border-gray-800/50"
                            >
                              <div className="px-3 py-2 space-y-1.5">
                                {sortedTrophies.map((t: any, i: number) => {
                                  const isW = t.result === 'winner' || t.result === 'position-1';
                                  const isRU = t.result === 'runner-up' || t.result === 'position-2';
                                  const posNum = t.result.startsWith('position-') ? t.result.split('-')[1] : null;
                                  return (
                                  <div key={i} className="flex items-center gap-2 text-xs">
                                    <div className="flex items-center justify-center w-5 h-5 flex-shrink-0">
                                      {isW ? <Trophy className="w-4 h-4 text-amber-400" /> :
                                       isRU ? <Medal className="w-4 h-4 text-gray-300" /> :
                                       t.result === 'position-3' ? <Medal className="w-4 h-4 text-orange-400" /> :
                                       t.result === 'qualified' ? <Check className="w-4 h-4 text-emerald-400" /> :
                                       posNum ? <span className="text-[10px] font-bold text-gray-300">#{posNum}</span> :
                                       <Medal className="w-4 h-4 text-gray-500" />}
                                    </div>
                                    <div className="text-gray-300 font-medium flex-1 truncate">{t.season_name}</div>
                                    <div className="text-[10px] text-gray-500 capitalize flex-shrink-0">
                                      {t.result === 'position-1' ? 'Winner' : t.result.startsWith('position-') ? `${t.result.split('-')[1]}${['1','21'].includes(t.result.split('-')[1]) ? 'st' : ['2','22'].includes(t.result.split('-')[1]) ? 'nd' : ['3','23'].includes(t.result.split('-')[1]) ? 'rd' : 'th'}` : (CUP_RESULT_LABEL[t.result] || t.result.replace(/-/g, ' '))}
                                    </div>
                                  </div>
                                  );
                                })}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                      );
                    })}
                  </div>
                );
              })()}

              <AnimatePresence>
                {trophySectionExpanded && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="mt-3 space-y-2">
                      <p className="text-[10px] text-gray-500 uppercase font-semibold">All Results</p>
                      {teamOverviewData.trophies.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {teamOverviewData.trophies.map((t: any, i: number) => {
                            const isW = t.result === 'winner' || t.result === 'position-1';
                            const isRU = t.result === 'runner-up' || t.result === 'position-2';
                            const posNum = t.result.startsWith('position-') ? t.result.split('-')[1] : null;
                            return (
                            <div key={i} className={cn(
                              "flex items-center gap-2 px-3 py-2.5 rounded-lg border group",
                              isW ? "bg-amber-500/10 border-amber-500/30" :
                              isRU ? "bg-gray-400/10 border-gray-400/30" :
                              t.result === 'position-3' ? "bg-orange-500/10 border-orange-500/30" :
                              t.result === 'qualified' ? "bg-emerald-500/10 border-emerald-500/30" :
                              t.result === 'not-qualified' ? "bg-rose-500/10 border-rose-500/30" :
                              "bg-[#0f0f1a] border-gray-800/50"
                            )}>
                              <div className="flex items-center justify-center w-6 h-6 flex-shrink-0">
                                {isW ? <Trophy className="w-5 h-5 text-amber-400" /> :
                                 isRU ? <Medal className="w-5 h-5 text-gray-300" /> :
                                 t.result === 'position-3' ? <Medal className="w-5 h-5 text-orange-400" /> :
                                 t.result === 'qualified' ? <Check className="w-5 h-5 text-emerald-400" /> :
                                 t.result === 'not-qualified' ? <X className="w-5 h-5 text-rose-400" /> :
                                 posNum ? <span className="text-xs font-bold text-gray-300">#{posNum}</span> :
                                 <Medal className="w-5 h-5 text-gray-500" />}
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className={cn("text-xs font-bold truncate", getCompetitionTheme(t.competition).color)}>{t.competition}</div>
                                <div className="text-[10px] text-gray-500">{t.season_name}</div>
                              </div>
                              <div className="text-[10px] text-gray-400 capitalize flex-shrink-0">{t.result === 'position-1' ? 'Winner' : t.result.startsWith('position-') ? `${t.result.split('-')[1]}${['1','21'].includes(t.result.split('-')[1]) ? 'st' : ['2','22'].includes(t.result.split('-')[1]) ? 'nd' : ['3','23'].includes(t.result.split('-')[1]) ? 'rd' : 'th'}` : (CUP_RESULT_LABEL[t.result] || t.result.replace(/-/g, ' '))}</div>
                              <div className="flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity flex gap-1">
                                <button onClick={(e) => { e.stopPropagation(); setEditingTrophy(t); setEditTrophyResult(t.result); setEditTrophyDetails(t.details || ''); }} className="text-gray-500 hover:text-blue-400 transition-colors">
                                  <Edit2 className="w-3 h-3" />
                                </button>
                                <button onClick={(e) => { e.stopPropagation(); handleDeleteTrophy(t.id, t.season_id); }} className="text-gray-500 hover:text-red-400 transition-colors">
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="text-center py-4 text-gray-500 text-sm">No trophies recorded yet</div>
                      )}
                      <button
                        className="w-full flex items-center justify-center gap-1 text-xs text-emerald-400 hover:text-emerald-300 py-2 border border-dashed border-gray-700 rounded-lg hover:border-emerald-500/30 transition-colors"
                        onClick={() => setShowStandaloneTrophyForm(true)}
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Trophy / Result
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* All-Time Best Streaks */}
            {teamOverviewData.allTimeStreaks && (
              <div id="home-streaks" style={homeSectionStyle('home-streaks')} className="bg-[#12121c] rounded-xl border border-gray-800 overflow-hidden">
                {/* Current active streaks across all seasons */}
                {(teamOverviewData.allTimeStreaks.currentWinStreak > 0 || teamOverviewData.allTimeStreaks.currentUnbeatenStreak > 0 || teamOverviewData.allTimeStreaks.currentCleanSheetStreak > 0 || teamOverviewData.allTimeStreaks.currentScoringRun > 0) && (
                  <>
                    <div className="px-4 py-3 border-b border-gray-800 flex items-center gap-2">
                      <Flame className="w-4 h-4 text-emerald-400" />
                      <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider font-semibold">Current Streaks (Across Seasons)</p>
                    </div>
                    <div className="divide-y divide-gray-800/80">
                      {teamOverviewData.allTimeStreaks.currentWinStreak > 0 && (
                        <StreakItem
                          label="Current Win Streak"
                          value={teamOverviewData.allTimeStreaks.currentWinStreak}
                          suffix="Matches"
                          icon={<Trophy className="w-4 h-4 text-amber-500" />}
                          onClick={teamOverviewData.allTimeStreaks.currentWinStreakMatches?.length > 0 ? () => setStreakDetail({ title: 'Current Win Streak', matches: teamOverviewData.allTimeStreaks.currentWinStreakMatches }) : undefined}
                        />
                      )}
                      {teamOverviewData.allTimeStreaks.currentLeagueWinStreak > 0 && (
                        <StreakItem
                          label="Current League Win Streak"
                          value={teamOverviewData.allTimeStreaks.currentLeagueWinStreak}
                          suffix="Matches"
                          icon={<Trophy className="w-4 h-4 text-amber-400" />}
                          onClick={teamOverviewData.allTimeStreaks.currentLeagueWinStreakMatches?.length > 0 ? () => setStreakDetail({ title: 'Current League Win Streak', matches: teamOverviewData.allTimeStreaks.currentLeagueWinStreakMatches }) : undefined}
                        />
                      )}
                      {teamOverviewData.allTimeStreaks.currentUnbeatenStreak > 0 && (
                        <StreakItem
                          label="Current Unbeaten Streak"
                          value={teamOverviewData.allTimeStreaks.currentUnbeatenStreak}
                          suffix="Matches"
                          icon={<Shield className="w-4 h-4 text-emerald-500" />}
                          onClick={teamOverviewData.allTimeStreaks.currentUnbeatenStreakMatches?.length > 0 ? () => setStreakDetail({ title: 'Current Unbeaten Streak', matches: teamOverviewData.allTimeStreaks.currentUnbeatenStreakMatches }) : undefined}
                        />
                      )}
                      {teamOverviewData.allTimeStreaks.currentCleanSheetStreak > 0 && (
                        <StreakItem
                          label="Current Clean Sheet Streak"
                          value={teamOverviewData.allTimeStreaks.currentCleanSheetStreak}
                          suffix="Matches"
                          icon={<Shield className="w-4 h-4 text-blue-500" />}
                          onClick={teamOverviewData.allTimeStreaks.currentCleanSheetStreakMatches?.length > 0 ? () => setStreakDetail({ title: 'Current Clean Sheet Streak', matches: teamOverviewData.allTimeStreaks.currentCleanSheetStreakMatches }) : undefined}
                        />
                      )}
                      {teamOverviewData.allTimeStreaks.currentScoringRun > 0 && (
                        <StreakItem
                          label="Current Scoring Run"
                          value={teamOverviewData.allTimeStreaks.currentScoringRun}
                          suffix="Matches"
                          icon={<Target className="w-4 h-4 text-rose-400" />}
                          onClick={teamOverviewData.allTimeStreaks.currentScoringRunMatches?.length > 0 ? () => setStreakDetail({ title: 'Current Scoring Run', matches: teamOverviewData.allTimeStreaks.currentScoringRunMatches }) : undefined}
                        />
                      )}
                    </div>
                  </>
                )}
                <div className="px-4 py-3 border-b border-gray-800 flex items-center gap-2">
                  <Flame className="w-4 h-4 text-orange-400" />
                  <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider font-semibold">All-Time Best Streaks</p>
                </div>
                <div className="divide-y divide-gray-800/80">
                  {teamOverviewData.allTimeStreaks.bestWinStreak > 0 && (
                    <StreakItem
                      label="Best Win Streak"
                      value={teamOverviewData.allTimeStreaks.bestWinStreak}
                      suffix="Matches"
                      icon={<Trophy className="w-4 h-4 text-amber-500" />}
                      onClick={teamOverviewData.allTimeStreaks.bestWinStreakMatches?.length > 0 ? () => setStreakDetail({ title: 'All-Time Best Win Streak', matches: teamOverviewData.allTimeStreaks.bestWinStreakMatches }) : undefined}
                    />
                  )}
                  {teamOverviewData.allTimeStreaks.bestLeagueWinStreak > 0 && (
                    <StreakItem
                      label="Best League Win Streak"
                      value={teamOverviewData.allTimeStreaks.bestLeagueWinStreak}
                      suffix="Matches"
                      icon={<Trophy className="w-4 h-4 text-amber-400" />}
                      onClick={teamOverviewData.allTimeStreaks.bestLeagueWinStreakMatches?.length > 0 ? () => setStreakDetail({ title: 'All-Time Best League Win Streak', matches: teamOverviewData.allTimeStreaks.bestLeagueWinStreakMatches }) : undefined}
                    />
                  )}
                  {teamOverviewData.allTimeStreaks.bestUnbeatenStreak > 0 && (
                    <StreakItem
                      label="Best Unbeaten Streak"
                      value={teamOverviewData.allTimeStreaks.bestUnbeatenStreak}
                      suffix="Matches"
                      icon={<Shield className="w-4 h-4 text-emerald-500" />}
                      onClick={teamOverviewData.allTimeStreaks.bestUnbeatenStreakMatches?.length > 0 ? () => setStreakDetail({ title: 'All-Time Best Unbeaten Streak', matches: teamOverviewData.allTimeStreaks.bestUnbeatenStreakMatches }) : undefined}
                    />
                  )}
                  {teamOverviewData.allTimeStreaks.bestCleanSheetStreak > 0 && (
                    <StreakItem
                      label="Best Clean Sheet Streak"
                      value={teamOverviewData.allTimeStreaks.bestCleanSheetStreak}
                      suffix="Matches"
                      icon={<Shield className="w-4 h-4 text-blue-500" />}
                      onClick={teamOverviewData.allTimeStreaks.bestCleanSheetStreakMatches?.length > 0 ? () => setStreakDetail({ title: 'All-Time Best Clean Sheet Streak', matches: teamOverviewData.allTimeStreaks.bestCleanSheetStreakMatches }) : undefined}
                    />
                  )}
                  {teamOverviewData.allTimeStreaks.bestScoringRun > 0 && (
                    <StreakItem
                      label="Best Scoring Run"
                      value={teamOverviewData.allTimeStreaks.bestScoringRun}
                      suffix="Matches"
                      icon={<Target className="w-4 h-4 text-rose-400" />}
                      onClick={teamOverviewData.allTimeStreaks.bestScoringRunMatches?.length > 0 ? () => setStreakDetail({ title: 'All-Time Best Scoring Run', matches: teamOverviewData.allTimeStreaks.bestScoringRunMatches }) : undefined}
                    />
                  )}
                  {teamOverviewData.allTimeStreaks.bestScoringStreak && teamOverviewData.allTimeStreaks.bestScoringStreak.maxMatches > 0 && (
                    <div
                      className="p-4 flex items-center justify-between hover:bg-gray-800/40 transition-colors cursor-pointer"
                      onClick={() => setStreakDetail({ title: 'All-Time Best Scoring Streak', matches: teamOverviewData.allTimeStreaks.bestScoringStreak.matches, playerName: teamOverviewData.allTimeStreaks.bestScoringStreak.name, statKey: 'goals' })}
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-rose-500/15 rounded-lg"><Target className="w-4 h-4 text-rose-400" /></div>
                        <div>
                          <p className="text-sm font-medium text-white">Best Scoring Streak</p>
                          <p className="text-xs text-gray-500">{teamOverviewData.allTimeStreaks.bestScoringStreak.name}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="text-right">
                          <p className="font-bold text-white">{teamOverviewData.allTimeStreaks.bestScoringStreak.maxMatches} <span className="text-xs font-normal text-gray-500">Matches</span></p>
                          <p className="text-xs font-medium text-emerald-400">{teamOverviewData.allTimeStreaks.bestScoringStreak.maxGoals} Goals</p>
                        </div>
                        <ChevronDown className="w-3.5 h-3.5 text-gray-600" />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Competition Breakdown */}
            <div id="home-competitions" style={homeSectionStyle('home-competitions')} className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
              <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1 font-semibold">
                <Shield className="w-3.5 h-3.5" /> By Competition
                {homeCompetitionFilter !== 'All' && (
                  <button className="ml-auto text-[10px] text-gray-500 hover:text-white px-2 py-0.5 rounded bg-gray-800 hover:bg-gray-700 transition-colors" onClick={() => { setHomeCompetitionFilter('All'); fetchTeamOverview(undefined, 'All'); }}>
                    Show All
                  </button>
                )}
              </p>
              <div className="space-y-1.5">
                {Object.entries(teamOverviewData.competitionBreakdown).sort((a: any, b: any) => b[1].matches - a[1].matches).map(([comp, data]: [string, any]) => (
                  <button key={comp} type="button" className={cn(
                    "w-full flex items-center justify-between px-3 py-2.5 rounded-lg border cursor-pointer hover:bg-[#15152a] transition-colors text-left",
                    homeCompetitionFilter === comp ? `bg-[#15152a] border-2` : "bg-[#0f0f1a] border-gray-800/30"
                  )} style={homeCompetitionFilter === comp ? { borderColor: getCompetitionTheme(comp).accent + 'cc', backgroundColor: getCompetitionTheme(comp).accent + '15' } : {}} onClick={() => {
                    const newFilter = homeCompetitionFilter === comp ? 'All' : comp;
                    setHomeCompetitionFilter(newFilter);
                    fetchTeamOverview(undefined, newFilter);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}>
                    <span className={cn("text-xs font-bold", getCompetitionTheme(comp).color)}>{comp}</span>
                    <div className="flex items-center gap-3 text-[10px]">
                      <span className="text-gray-500">{data.matches}P</span>
                      <span className="text-emerald-400">{data.wins}W</span>
                      <span className="text-gray-400">{data.draws}D</span>
                      <span className="text-rose-400">{data.losses}L</span>
                      <span className="text-gray-300">{data.gf}-{data.ga}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>


            {/* Player Search - Home */}
            {teamOverviewData.topPlayers.length > 0 && (
              <div className="bg-[#12121c] rounded-xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
                <div className="px-5 py-3 flex items-center gap-2">
                  <Search className="w-5 h-5 text-blue-400 flex-shrink-0" />
                  <input
                    type="text"
                    placeholder="Search players across all seasons..."
                    className="flex-1 bg-transparent text-white text-sm outline-none placeholder-gray-500"
                    value={seasonPlayerSearch}
                    onChange={e => setSeasonPlayerSearch(e.target.value)}
                  />
                  {seasonPlayerSearch && (
                    <button onClick={() => setSeasonPlayerSearch('')} className="text-gray-500 hover:text-white"><X className="w-4 h-4" /></button>
                  )}
                </div>
                {seasonPlayerSearch.trim() && (() => {
                  const query = seasonPlayerSearch.toLowerCase().trim();
                  const results = teamOverviewData.topPlayers.filter((p: any) => p.name.toLowerCase().includes(query));
                  return results.length > 0 ? (
                    <div className="divide-y divide-gray-800/50 max-h-60 overflow-y-auto border-t border-gray-800">
                      {results.map((p: any) => (
                        <button key={p.name} className="w-full px-5 py-2.5 flex items-center gap-3 hover:bg-gray-800/30 transition-colors text-left"
                          onClick={() => {
                            // Navigate to HoF player card
                            const rawEntry = null;
                            const fmStats = { goals: p.goals, assists: p.assists, matches: p.matches };
                            setEditingHofEntry({
                              player_name: p.name, _original_name: p.name,
                              team_name: teamOverviewData.teamName,
                              shirt_number: p.shirtNumber ?? null,
                              position: p.position || null,
                              detail: '',
                              category: 'most_appearances',
                              fm_goals: fmStats.goals, fm_assists: fmStats.assists, fm_apps: fmStats.matches,
                              rw_goals: 0, rw_assists: 0, rw_apps: 0,
                              _scorer_id: null, _apps_id: null, _assist_id: null,
                              _is_legend: false, _legend_id: null,
                            });
                            setHofPlayerMatches(null);
                            setHofSplitMode(false); setHofSplitSelected(new Set()); setHofSplitNewName('');
                            setSeasonPlayerSearch('');
                          }}>
                          <div className="flex-1 min-w-0">
                            <span className="text-sm font-medium text-white truncate block">{p.name}</span>
                            <span className="text-[10px] text-gray-500">{p.matches} apps</span>
                          </div>
                          <div className="flex gap-2 text-[10px]">
                            {p.goals > 0 && <span className="text-emerald-400 font-bold">{p.goals}G</span>}
                            {p.assists > 0 && <span className="text-blue-400 font-bold">{p.assists}A</span>}
                            {p.avgRating && <span className="text-amber-400">★{p.avgRating}</span>}
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="px-5 py-4 text-center text-gray-500 text-sm border-t border-gray-800">No players found</div>
                  );
                })()}
              </div>
            )}

            {teamOverviewData.topPlayers.length > 0 && (() => {
              const allPlayers = teamOverviewData.topPlayers;
              const sortPlayers = (list: any[], sortKey: string) => [...list].sort((a: any, b: any) => {
                if (sortKey === 'avgRating') return (b.avgRating || 0) - (a.avgRating || 0);
                return (b[sortKey] || 0) - (a[sortKey] || 0);
              });
              const sortButtons = (current: string, setter: any, options: { key: string; label: string }[]) => (
                <div className="flex gap-0.5 ml-auto">
                  {options.map(o => (
                    <button key={o.key} onClick={() => setter(o.key)}
                      className={cn("text-[8px] px-1 py-0.5 rounded transition-colors", current === o.key ? 'bg-gray-600 text-white' : 'text-gray-600 hover:text-gray-400')}>
                      {o.label}
                    </button>
                  ))}
                </div>
              );
              const scorersList = sortPlayers(allPlayers.filter((p: any) => p.goals > 0 && p.matches >= 25), homeScorerSort);
              const assistersList = sortPlayers(allPlayers.filter((p: any) => p.assists > 0 && p.matches >= 25), homeAssisterSort);
              const ratedList = sortPlayers(allPlayers.filter((p: any) => p.avgRating > 0 && p.matches >= 25), homeRatedSort);
              const appsList = sortPlayers(allPlayers, homeAppsSort);
              const openHomePlayerCard = (p: any) => {
                const rawEntry = hallOfFameData?.rawEntries?.find((e: any) => e.player_name === p.name);
                editHofPlayer(rawEntry, {
                  name: p.name,
                  category: 'most_appearances',
                  goals: p.goals,
                  apps: p.matches,
                  shirtNumber: p.shirtNumber,
                  detail: '',
                });
              };
              const renderList = (list: any[], showAll: boolean, setShowAll: (v: boolean) => void, sortKey: string, color: string) => (
                <>
                  <div className="space-y-1">
                    {list.slice(0, showAll ? undefined : 10).map((p: any, i: number) => (
                      <button key={p.name} className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg bg-gray-800/30 hover:bg-gray-800/50 transition-colors text-left"
                        onClick={() => openHomePlayerCard(p)}>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] text-gray-600 w-4 text-right flex-shrink-0">{i + 1}</span>
                          <span className="text-sm text-gray-300 truncate">{p.name}</span>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0 text-[10px]">
                          <span className={sortKey === 'goals' ? `font-bold ${color}` : 'text-gray-600'}>{p.goals}G</span>
                          <span className={sortKey === 'assists' ? `font-bold ${color}` : 'text-gray-600'}>{p.assists}A</span>
                          <span className={sortKey === 'matches' ? `font-bold ${color}` : 'text-gray-600'}>{p.matches}P</span>
                          {p.avgRating > 0 && <span className={sortKey === 'avgRating' ? `font-bold ${color}` : 'text-gray-600'}>{p.avgRating}</span>}
                        </div>
                      </button>
                    ))}
                  </div>
                  {list.length > 10 && (
                    <button onClick={() => setShowAll(!showAll)} className="w-full p-2 text-xs font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1 mt-1 rounded-lg" style={{ color: theme.primary }}>
                      <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", showAll && "rotate-180")} /> {showAll ? 'Show Less' : `View All ${list.length}`}
                    </button>
                  )}
                </>
              );
              return (
                <>
                <div id="home-top-players" style={homeSectionStyle('home-top-players')} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {scorersList.length > 0 && (
                    <div className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
                      <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1 font-semibold">
                        <Target className="w-3.5 h-3.5 text-emerald-400" /> Top Scorers <span className="text-gray-600 normal-case ml-1">(25+ apps)</span>
                        {sortButtons(homeScorerSort, setHomeScorerSort, [{ key: 'goals', label: 'G' }, { key: 'assists', label: 'A' }, { key: 'matches', label: 'P' }, { key: 'avgRating', label: 'Rtg' }])}
                      </p>
                      {renderList(scorersList, showAllHomeScorers, setShowAllHomeScorers, homeScorerSort, 'text-emerald-400')}
                    </div>
                  )}
                  {assistersList.length > 0 && (
                    <div className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
                      <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1 font-semibold">
                        <TrendingUp className="w-3.5 h-3.5 text-blue-400" /> Top Assisters <span className="text-gray-600 normal-case ml-1">(25+ apps)</span>
                        {sortButtons(homeAssisterSort, setHomeAssisterSort, [{ key: 'assists', label: 'A' }, { key: 'goals', label: 'G' }, { key: 'matches', label: 'P' }, { key: 'avgRating', label: 'Rtg' }])}
                      </p>
                      {renderList(assistersList, showAllHomeAssisters, setShowAllHomeAssisters, homeAssisterSort, 'text-blue-400')}
                    </div>
                  )}
                  {ratedList.length > 0 && (
                    <div className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
                      <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1 font-semibold">
                        <Star className="w-3.5 h-3.5 text-amber-400" /> Top Rated <span className="text-gray-600 normal-case ml-1">(25+ apps)</span>
                        {sortButtons(homeRatedSort, setHomeRatedSort, [{ key: 'avgRating', label: 'Rtg' }, { key: 'goals', label: 'G' }, { key: 'assists', label: 'A' }, { key: 'matches', label: 'P' }])}
                      </p>
                      {renderList(ratedList, showAllHomeRated, setShowAllHomeRated, homeRatedSort, 'text-amber-400')}
                    </div>
                  )}
                </div>
                {/* All-Time Appearances */}
                <div id="home-appearances" style={homeSectionStyle('home-appearances')} className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
                  <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1 font-semibold">
                    <Users className="w-3.5 h-3.5" style={{ color: theme.primary }} /> All-Time Appearances
                    {sortButtons(homeAppsSort, setHomeAppsSort, [{ key: 'matches', label: 'P' }, { key: 'goals', label: 'G' }, { key: 'assists', label: 'A' }, { key: 'avgRating', label: 'Rtg' }])}
                  </p>
                  {renderList(appsList, showAllHomeApps, setShowAllHomeApps, homeAppsSort, 'text-white')}
                </div>
                </>
              );
            })()}

            {/* Season by Season */}
            {/* League Points Comparison (Ligat Ha'Al, PPM over 36-match season) */}
            {teamOverviewData.seasons.some((s: any) => s.league?.matches > 0) && (() => {
              const rows = teamOverviewData.seasons
                .filter((s: any) => s.league && s.league.matches > 0)
                .map((s: any) => ({
                  id: s.id,
                  name: s.name,
                  matches: s.league.matches,
                  wins: s.league.wins,
                  draws: s.league.draws,
                  losses: s.league.losses,
                  points: s.league.points,
                  ppm: s.league.pointsPerMatch,
                  projected: s.league.projectedPoints,
                  isFullSeason: s.league.matches >= 30,
                }))
                .sort((a: any, b: any) => (a.name || '').localeCompare(b.name || ''));
              if (rows.length === 0) return null;
              const fullSeasonRows = rows.filter((r: any) => r.isFullSeason);
              const careerAvgPPM = fullSeasonRows.length > 0
                ? fullSeasonRows.reduce((a: number, r: any) => a + r.ppm, 0) / fullSeasonRows.length
                : rows.reduce((a: number, r: any) => a + r.ppm, 0) / rows.length;
              const careerProjected = Math.round(careerAvgPPM * 36);
              const bestPPM = Math.max(...rows.map((r: any) => r.ppm));
              const worstPPM = Math.min(...rows.map((r: any) => r.ppm));
              const barMax = Math.max(bestPPM, 3); // scale bars up to 3 PPM (perfect)
              const ppmColor = (v: number) => v >= 2.2 ? 'text-emerald-400' : v >= 1.7 ? 'text-amber-400' : 'text-rose-400';
              const barColor = (v: number) => v >= 2.2 ? 'bg-emerald-500' : v >= 1.7 ? 'bg-amber-500' : 'bg-rose-500';
              return (
                <div id="home-league-points" className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider flex items-center gap-1 font-semibold">
                      <TrendingUp className="w-3.5 h-3.5" /> League Points per Match
                    </p>
                    <span className="text-[9px] text-gray-500">Ligat Ha'Al · 36 max</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mb-4">
                    <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                      <div className="text-[9px] text-gray-500 uppercase">Career PPM</div>
                      <div className={cn("text-lg font-bold", ppmColor(careerAvgPPM))}>{careerAvgPPM.toFixed(2)}</div>
                      <div className="text-[9px] text-gray-600">~{careerProjected} pts / 36</div>
                    </div>
                    <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                      <div className="text-[9px] text-emerald-500 uppercase">Best</div>
                      <div className="text-lg font-bold text-emerald-400">{bestPPM.toFixed(2)}</div>
                      <div className="text-[9px] text-gray-600">{rows.find((r: any) => r.ppm === bestPPM)?.name}</div>
                    </div>
                    <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                      <div className="text-[9px] text-rose-500 uppercase">Worst</div>
                      <div className="text-lg font-bold text-rose-400">{worstPPM.toFixed(2)}</div>
                      <div className="text-[9px] text-gray-600">{rows.find((r: any) => r.ppm === worstPPM)?.name}</div>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {rows.map((r: any) => (
                      <div
                        key={r.id}
                        className="group cursor-pointer"
                        onClick={() => {
                          const season = seasons.find(ss => ss.id === r.id);
                          if (season) { setSelectedSeason(season); setSelectedCompetition("Ligat Ha'Al"); }
                        }}
                      >
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="text-white font-semibold w-20 flex-shrink-0 truncate">{r.name}</span>
                          <div className="flex-1 h-4 bg-gray-800/50 rounded-sm relative overflow-hidden">
                            <div
                              className={cn("absolute left-0 top-0 bottom-0 rounded-sm transition-all group-hover:opacity-90", barColor(r.ppm))}
                              style={{ width: `${Math.min(100, (r.ppm / barMax) * 100)}%` }}
                            />
                            <div className="absolute inset-0 flex items-center justify-between px-1.5">
                              <span className="text-[9px] text-white/90 font-bold drop-shadow">{r.points} pts · {r.matches}M</span>
                              <span className={cn("text-[10px] font-extrabold drop-shadow", r.ppm >= barMax * 0.7 ? 'text-white' : 'text-white/90')}>
                                {r.ppm.toFixed(2)}
                              </span>
                            </div>
                          </div>
                          <span className="text-[9px] text-gray-500 w-10 text-right flex-shrink-0">{r.isFullSeason ? `~${r.projected}` : `${r.matches}/36`}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="text-[9px] text-gray-600 mt-3 leading-relaxed">
                    Tap a season to open it filtered to Ligat Ha'Al. "~N" on the right = projected points over a full 36-match season (shown only when the season is nearly complete).
                  </p>
                </div>
              );
            })()}

            <div id="home-seasons" style={homeSectionStyle('home-seasons')} className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
              <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1 font-semibold">
                <Calendar className="w-3.5 h-3.5" /> Season by Season
              </p>
              <div className="space-y-1.5">
                {teamOverviewData.seasons.map((s: any) => (
                  <div key={s.id} className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-[#0f0f1a] border border-gray-800/30 hover:bg-[#15152a] cursor-pointer transition-colors" onClick={() => {
                    const season = seasons.find(ss => ss.id === s.id);
                    if (season) setSelectedSeason(season);
                  }}>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white">{s.name}</span>
                      <span className="text-[10px] text-gray-600">{s.matches}P</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1 text-[10px]">
                        <span className="text-emerald-400">{s.wins}W</span>
                        <span className="text-gray-400">{s.draws}D</span>
                        <span className="text-rose-400">{s.losses}L</span>
                      </div>
                      <span className="text-xs text-gray-300">{s.goalsFor}-{s.goalsAgainst}</span>
                      {s.trophies.length > 0 && (
                        <div className="flex items-center gap-0.5">
                          {s.trophies.map((t: any, i: number) => {
                            const isW = t.result === 'winner' || t.result === 'position-1';
                            const isRU = t.result === 'runner-up' || t.result === 'position-2';
                            const posNum = t.result.startsWith('position-') ? t.result.split('-')[1] : null;
                            return (
                              <span key={i} className="inline-flex items-center" title={`${t.competition}: ${t.result}`}>
                                {isW ? <Trophy className="w-3 h-3 text-amber-400" /> :
                                 isRU ? <Medal className="w-3 h-3 text-gray-300" /> :
                                 t.result === 'position-3' ? <Medal className="w-3 h-3 text-orange-400" /> :
                                 t.result === 'qualified' ? <Check className="w-3 h-3 text-emerald-400" /> :
                                 t.result === 'not-qualified' ? <X className="w-3 h-3 text-rose-400" /> :
                                 posNum ? <span className="text-[9px] font-bold text-gray-300">#{posNum}</span> :
                                 <Medal className="w-3 h-3 text-gray-500" />}
                              </span>
                            );
                          })}
                        </div>
                      )}
                      <ChevronRight className="w-4 h-4 text-gray-600" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Rival Teams (Cross-Season) */}
            {rivalsData?.rivals?.length > 0 && (
              <div id="home-rivals" style={homeSectionStyle('home-rivals')} className="bg-[#12121c] rounded-xl border border-gray-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-800 flex items-center gap-2">
                  <Swords className="w-4 h-4 text-rose-400" />
                  <p className="text-sm font-bold text-white">Rival Teams</p>
                  <span className="text-[10px] text-gray-500 ml-auto">min 3 matches</span>
                </div>
                <div className="divide-y divide-gray-800/50 max-h-[500px] overflow-y-auto">
                  {rivalsData.rivals.slice(0, showAllHomeRivals ? undefined : 5).map((r: any, idx: number) => {
                    const isExpanded = expandedRival === r.name;
                    const winRate = r.winRate.toFixed(0);
                    const rColor = Number(winRate) >= 60 ? 'text-emerald-400' : Number(winRate) >= 40 ? 'text-amber-400' : 'text-rose-400';
                    return (
                      <div key={r.name}>
                        <div
                          className="px-4 py-3 hover:bg-gray-800/40 cursor-pointer transition-colors"
                          onClick={() => setExpandedRival(isExpanded ? null : r.name)}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-gray-600 font-mono text-xs w-5 flex-shrink-0">{idx + 1}.</span>
                              <span className="text-sm font-bold text-gray-200 truncate">{r.name}</span>
                              <span className="text-[10px] text-gray-600 flex-shrink-0">{r.matches}P</span>
                              {r.seasons.length > 1 && <span className="text-[9px] text-gray-600 flex-shrink-0">{r.seasons.length} seasons</span>}
                            </div>
                            <div className="flex items-center gap-2 flex-shrink-0">
                              <div className="flex items-center gap-1 text-[10px]">
                                <span className="text-emerald-400">{r.wins}W</span>
                                <span className="text-gray-400">{r.draws}D</span>
                                <span className="text-rose-400">{r.losses}L</span>
                              </div>
                              <span className={cn("text-xs font-bold", rColor)}>{winRate}%</span>
                              <ChevronDown className={cn("w-3.5 h-3.5 text-gray-600 transition-transform", isExpanded && "rotate-180")} />
                            </div>
                          </div>
                          {/* Current streak indicator */}
                          {r.currentStreak.count >= 2 && (
                            <div className="mt-1 flex items-center gap-1">
                              <span className={cn("text-[9px] px-1.5 py-0.5 rounded-full font-medium",
                                r.currentStreak.type === 'W' ? 'bg-emerald-500/15 text-emerald-400' :
                                r.currentStreak.type === 'L' ? 'bg-rose-500/15 text-rose-400' : 'bg-gray-700/50 text-gray-400'
                              )}>
                                {r.currentStreak.count} {r.currentStreak.type === 'W' ? 'wins' : r.currentStreak.type === 'L' ? 'losses' : 'draws'} in a row
                              </span>
                            </div>
                          )}
                        </div>
                        {isExpanded && (
                          <div className="px-4 pb-3 space-y-3">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                                <div className="text-[9px] text-gray-500 uppercase">Goals For</div>
                                <div className="text-sm font-bold text-white">{r.goalsFor}</div>
                                <div className="text-[9px] text-gray-600">{(r.goalsFor / r.matches).toFixed(1)}/match</div>
                              </div>
                              <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                                <div className="text-[9px] text-gray-500 uppercase">Goals Against</div>
                                <div className="text-sm font-bold text-white">{r.goalsAgainst}</div>
                                <div className="text-[9px] text-gray-600">{(r.goalsAgainst / r.matches).toFixed(1)}/match</div>
                              </div>
                              <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                                <div className="text-[9px] text-gray-500 uppercase">Home</div>
                                <div className="text-xs font-bold text-white">{r.homeRecord.w}W {r.homeRecord.d}D {r.homeRecord.l}L</div>
                              </div>
                              <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                                <div className="text-[9px] text-gray-500 uppercase">Away</div>
                                <div className="text-xs font-bold text-white">{r.awayRecord.w}W {r.awayRecord.d}D {r.awayRecord.l}L</div>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {r.biggestWin && (
                                <div className="bg-emerald-500/10 rounded-lg px-3 py-1.5 border border-emerald-800/30">
                                  <span className="text-[9px] text-emerald-500 uppercase">Biggest Win </span>
                                  <span className="text-xs font-bold text-emerald-400">{r.biggestWin.goals_for}-{r.biggestWin.goals_against}</span>
                                  <span className="text-[9px] text-gray-500 ml-1">{r.biggestWin.match_date ? new Date(r.biggestWin.match_date + 'T00:00:00').toLocaleDateString('en-GB') : ''}</span>
                                </div>
                              )}
                              {r.biggestLoss && (
                                <div className="bg-rose-500/10 rounded-lg px-3 py-1.5 border border-rose-800/30">
                                  <span className="text-[9px] text-rose-500 uppercase">Biggest Loss </span>
                                  <span className="text-xs font-bold text-rose-400">{r.biggestLoss.goals_for}-{r.biggestLoss.goals_against}</span>
                                  <span className="text-[9px] text-gray-500 ml-1">{r.biggestLoss.match_date ? new Date(r.biggestLoss.match_date + 'T00:00:00').toLocaleDateString('en-GB') : ''}</span>
                                </div>
                              )}
                              {r.bestWinStreak > 1 && (
                                <div className="bg-amber-500/10 rounded-lg px-3 py-1.5 border border-amber-800/30">
                                  <span className="text-[9px] text-amber-500 uppercase">Best Win Streak </span>
                                  <span className="text-xs font-bold text-amber-400">{r.bestWinStreak} matches</span>
                                </div>
                              )}
                            </div>
                            {/* Last matches */}
                            <div>
                              <p className="text-[9px] text-gray-500 uppercase mb-1">Recent Matches</p>
                              <div className="flex gap-1">
                                {r.matchHistory.map((m: any) => {
                                  const result = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                                  return (
                                    <div key={m.id} className={cn("w-6 h-6 rounded flex items-center justify-center text-[10px] font-bold cursor-pointer",
                                      result === 'W' ? 'bg-emerald-500/20 text-emerald-400' : result === 'L' ? 'bg-rose-500/20 text-rose-400' : 'bg-gray-700/50 text-gray-400'
                                    )} title={`${m.goals_for}-${m.goals_against} vs ${m.opponent} (${m.match_date || ''})`} onClick={() => setViewingMatchId(m.id)}>
                                      {result}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {rivalsData.rivals.length > 5 && (
                    <button onClick={() => setShowAllHomeRivals(!showAllHomeRivals)} className="w-full p-3 text-sm font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1 border-t border-gray-800" style={{ color: theme.primary }}>
                      <ChevronDown className={cn("w-4 h-4 transition-transform", showAllHomeRivals && "rotate-180")} /> {showAllHomeRivals ? 'Show Less' : `View All ${rivalsData.rivals.length} Rivals`}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Clutch Players (Cross-Season) */}
            {clutchData?.clutchPlayers?.length > 0 && !selectedSeason && (
              <div id="home-clutch" style={homeSectionStyle('home-clutch')} className="bg-[#12121c] rounded-xl border border-gray-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-800 flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-400" />
                  <p className="text-sm font-bold text-white">Clutch Players</p>
                  <span className="text-[10px] text-gray-500 ml-auto">all-time</span>
                </div>
                <div className="p-3">
                  {/* Tabs */}
                  <div className="flex gap-1 mb-3 overflow-x-auto">
                    {([['overview', 'Top Clutch'], ['late', 'Late Goals (80+)'], ['winning', 'Winning Goals'], ['bigGame', 'Big Games']] as const).map(([key, label]) => (
                      <button key={key} onClick={() => setClutchTab(key)}
                        className={cn("px-2 py-1 rounded text-[10px] font-medium whitespace-nowrap transition-colors",
                          clutchTab === key ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' : 'text-gray-500 hover:text-gray-300'
                        )}>{label}</button>
                    ))}
                  </div>
                  <div className="space-y-1.5">
                    {clutchTab === 'overview' && clutchData.clutchPlayers.slice(0, showAllClutchHome ? undefined : 5).map((p: any, i: number) => (
                      <div key={p.name} className="flex items-center justify-between px-3 py-2 rounded-lg bg-gray-800/30">
                        <div className="flex items-center gap-2">
                          <span className="text-gray-600 font-mono text-xs w-4">{i + 1}.</span>
                          <span className="text-sm font-medium text-gray-200">{p.name}</span>
                        </div>
                        <div className="flex items-center gap-2 text-[10px]">
                          {p.lateGoals > 0 && <span className="text-purple-400">{p.lateGoals} late</span>}
                          {p.winningGoals > 0 && <span className="text-amber-400">{p.winningGoals} winners</span>}
                          {p.bigGameGoals > 0 && <span className="text-cyan-400">{p.bigGameGoals} big game</span>}
                          <span className="font-bold text-white ml-1">{p.clutchScore}</span>
                        </div>
                      </div>
                    ))}
                    {clutchTab === 'late' && clutchData.lateGoals.slice(0, showAllClutchHome ? undefined : 5).map((p: any, i: number) => (
                      <div key={p.name} className="flex items-center justify-between px-3 py-2 rounded-lg bg-gray-800/30">
                        <div className="flex items-center gap-2">
                          <span className="text-gray-600 font-mono text-xs w-4">{i + 1}.</span>
                          <span className="text-sm font-medium text-gray-200">{p.name}</span>
                        </div>
                        <span className="text-sm font-bold text-purple-400">{p.goals} goals</span>
                      </div>
                    ))}
                    {clutchTab === 'winning' && clutchData.winningGoals.slice(0, showAllClutchHome ? undefined : 5).map((p: any, i: number) => (
                      <div key={p.name} className="flex items-center justify-between px-3 py-2 rounded-lg bg-gray-800/30">
                        <div className="flex items-center gap-2">
                          <span className="text-gray-600 font-mono text-xs w-4">{i + 1}.</span>
                          <span className="text-sm font-medium text-gray-200">{p.name}</span>
                        </div>
                        <span className="text-sm font-bold text-amber-400">{p.goals} winners</span>
                      </div>
                    ))}
                    {clutchTab === 'bigGame' && clutchData.bigGamePlayers.slice(0, showAllClutchHome ? undefined : 5).map((p: any, i: number) => (
                      <div key={p.name} className="flex items-center justify-between px-3 py-2 rounded-lg bg-gray-800/30">
                        <div className="flex items-center gap-2">
                          <span className="text-gray-600 font-mono text-xs w-4">{i + 1}.</span>
                          <span className="text-sm font-medium text-gray-200">{p.name}</span>
                        </div>
                        <div className="flex items-center gap-2 text-[10px]">
                          <span className="text-cyan-400">{p.goals}G</span>
                          <span className="text-blue-400">{p.assists}A</span>
                          <span className="text-gray-500">{p.matches} matches</span>
                        </div>
                      </div>
                    ))}
                    {(() => {
                      const currentList = clutchTab === 'overview' ? clutchData.clutchPlayers : clutchTab === 'late' ? clutchData.lateGoals : clutchTab === 'winning' ? clutchData.winningGoals : clutchData.bigGamePlayers;
                      return currentList?.length > 5 ? (
                        <button onClick={() => setShowAllClutchHome(!showAllClutchHome)} className="w-full p-2 text-xs font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1 rounded-lg" style={{ color: theme.primary }}>
                          <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", showAllClutchHome && "rotate-180")} /> {showAllClutchHome ? 'Show Less' : `View All ${currentList.length}`}
                        </button>
                      ) : null;
                    })()}
                  </div>
                </div>
              </div>
            )}
            {/* All-Time Goal Partnerships */}
            {homePartnershipsData?.partnerships?.length > 0 && (() => {
              const filtered = homePartnershipsData.partnerships.filter((p: any) => Number(p.count) >= 8);
              if (filtered.length === 0) return null;
              return (
                <div id="home-partnerships" style={homeSectionStyle('home-partnerships')} className="bg-[#12121c] rounded-xl border border-gray-800 overflow-hidden">
                  <div className="px-4 py-3 border-b border-gray-800 flex items-center gap-2">
                    <GitBranch className="w-4 h-4" style={{ color: theme.primary }} />
                    <p className="text-sm font-bold text-white">All-Time Goal Partnerships</p>
                    <span className="text-[10px] text-gray-500 ml-auto">min 8 goals</span>
                  </div>
                  <div className="divide-y divide-gray-800/50">
                    {filtered.slice(0, showAllHomePartnerships ? undefined : 5).map((p: any, i: number) => {
                      const pKey = `${p.player_id}-${p.assist_player_id}`;
                      const detailElId = `home-partnership-detail-${pKey}`;
                      return (
                      <div key={i}>
                        <div className="px-4 py-2.5 flex items-center gap-2 hover:bg-gray-800/30 transition-colors cursor-pointer"
                          onClick={async () => {
                            const el = document.getElementById(detailElId);
                            if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); return; }
                            try {
                              const teamName = teamOverviewData?.teamName;
                              const res = await fetch(`/api/teams/${encodeURIComponent(teamName)}/goal-partnerships/${p.player_id}/${p.assist_player_id}`);
                              const data = await res.json();
                              const container = document.getElementById(detailElId);
                              if (container) {
                                container.innerHTML = (data.matches || []).map((m: any) =>
                                  `<div class="flex items-center justify-between text-[10px] py-1.5 border-b border-gray-800/30 last:border-0">
                                    <span class="text-purple-400 font-bold">${m.minute ? m.minute + "'" : ''}</span>
                                    <span class="text-gray-300">${m.opponent}</span>
                                    <span class="text-gray-500">${m.goals_for}-${m.goals_against}</span>
                                    <span class="text-gray-500">${m.competition || ''}</span>
                                    <span class="text-gray-600">${m.season_name || ''}</span>
                                    <span class="text-gray-600">${m.match_date || ''}</span>
                                  </div>`
                                ).join('');
                                container.classList.remove('hidden');
                              }
                            } catch (_) {}
                          }}
                        >
                          <span className="text-xs font-bold text-gray-600 w-5">#{i + 1}</span>
                          <span className="text-sm text-blue-400 font-medium">{p.assister_name}</span>
                          <span className="text-gray-600 text-xs">→</span>
                          <span className="text-sm text-emerald-400 font-medium">{p.scorer_name}</span>
                          <div className="ml-auto flex items-center gap-1">
                            <span className="text-lg font-bold text-white">{p.count}</span>
                            <span className="text-[9px] text-gray-500">goals</span>
                            <ChevronDown className="w-3.5 h-3.5 text-gray-600" />
                          </div>
                        </div>
                        <div id={detailElId} className="hidden bg-[#080812] rounded-b-lg px-3 py-2 border-x border-b border-gray-800/30 max-h-48 overflow-y-auto" />
                      </div>
                      );
                    })}
                  </div>
                  {filtered.length > 5 && (
                    <button onClick={() => setShowAllHomePartnerships(!showAllHomePartnerships)} className="w-full p-3 text-sm font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1 border-t border-gray-800" style={{ color: theme.primary }}>
                      <ChevronDown className={cn("w-4 h-4 transition-transform", showAllHomePartnerships && "rotate-180")} /> {showAllHomePartnerships ? 'Show Less' : `View All ${filtered.length} Partnerships`}
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* Loading state for team overview */}
        {!selectedSeason && !teamOverviewData && loadingTeamOverview && (
          <div className="flex items-center justify-center py-20">
            <RefreshCw className="w-8 h-8 text-gray-500 animate-spin" />
          </div>
        )}

        {/* Empty state - no season selected and no team overview */}
        {!selectedSeason && !teamOverviewData && !loadingTeamOverview && (
          <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
            <Trophy className="w-16 h-16 text-gray-600" />
            <h2 className="text-2xl font-bold text-white">Welcome to FM Stats Tracker</h2>
            <p className="text-gray-400 max-w-md">
              {seasons.length > 0
                ? 'Select a season from the menu above to view stats, or create a new one.'
                : 'Create your first season to start tracking your Football Manager stats.'}
            </p>
            <Button
              className="mt-4"
              onClick={() => { setIsCreatingSeason(true); setSeasonCreateMode('choose'); }}
            >
              <Plus className="w-4 h-4 mr-2" /> Create New Season
            </Button>
          </div>
        )}

        {/* Create Season Modal/Dialog */}
        <AnimatePresence>
          {isCreatingSeason && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4"
            >
              <motion.div 
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-md"
              >
                <h2 className="text-xl font-bold mb-4 text-white">Create New Season</h2>
                {/* Mode chooser: show only if there are previous seasons with a team */}
                {(() => {
                  const previousSeasonWithTeam = [...seasons].find(s => s.team_name);
                  const hasPreviousTeam = !!previousSeasonWithTeam;
                  const effectiveMode = (!hasPreviousTeam && seasonCreateMode === 'choose') ? 'manual' : seasonCreateMode;

                  if (effectiveMode === 'choose') {
                    return (
                      <div className="space-y-3">
                        <p className="text-sm text-gray-400 mb-4">How would you like to set up this season?</p>
                        <button
                          type="button"
                          className="w-full p-4 rounded-lg border border-gray-700/50 bg-[#0f0f1a] hover:bg-gray-800/70 transition-colors text-right"
                          onClick={() => setSeasonCreateMode('manual')}
                        >
                          <div className="font-medium text-white mb-1">Manual Setup</div>
                          <div className="text-xs text-gray-400">Choose country, team, and competitions from scratch</div>
                        </button>
                        <button
                          type="button"
                          className="w-full p-4 rounded-lg border border-gray-700/50 bg-[#0f0f1a] hover:bg-gray-800/70 transition-colors text-right"
                          onClick={async () => {
                            if (previousSeasonWithTeam) {
                              const teamName = previousSeasonWithTeam.team_name!;
                              setNewSeasonTeam(teamName);
                              if (TEAM_THEMES[teamName]) setNewSeasonColor(TEAM_THEMES[teamName].primary);
                              else if (previousSeasonWithTeam.team_color) setNewSeasonColor(previousSeasonWithTeam.team_color);
                              const detectedCountry = TEAM_COUNTRY_MAP[teamName];
                              if (detectedCountry && COUNTRIES[detectedCountry]) {
                                setNewSeasonCountry(detectedCountry);
                              }
                              // Copy competitions from the previous season (includes local + european + custom)
                              try {
                                const res = await fetch(`/api/seasons/${previousSeasonWithTeam.id}/competitions`);
                                if (res.ok) {
                                  const comps = await res.json();
                                  const compNames: string[] = (comps || []).map((c: any) => c.competition);
                                  if (compNames.length > 0) {
                                    setNewSeasonCompetitions(compNames);
                                  } else if (detectedCountry && COUNTRIES[detectedCountry]) {
                                    setNewSeasonCompetitions([...COUNTRIES[detectedCountry].localCompetitions]);
                                  }
                                } else if (detectedCountry && COUNTRIES[detectedCountry]) {
                                  setNewSeasonCompetitions([...COUNTRIES[detectedCountry].localCompetitions]);
                                }
                              } catch {
                                if (detectedCountry && COUNTRIES[detectedCountry]) {
                                  setNewSeasonCompetitions([...COUNTRIES[detectedCountry].localCompetitions]);
                                }
                              }
                            }
                            setSeasonCreateMode('from_previous');
                          }}
                        >
                          <div className="font-medium text-white mb-1 flex items-center gap-2 justify-end">
                            {previousSeasonWithTeam?.team_name && TEAM_THEMES[previousSeasonWithTeam.team_name] && (
                              <div className="w-4 h-4 rounded-full" style={{ backgroundColor: TEAM_THEMES[previousSeasonWithTeam.team_name].primary }} />
                            )}
                            Use team from previous season
                          </div>
                          <div className="text-xs text-gray-400">
                            Continue with {previousSeasonWithTeam?.team_name ? (TEAM_ENGLISH_NAMES[previousSeasonWithTeam.team_name] || previousSeasonWithTeam.team_name) : ''} — just pick European competitions
                          </div>
                        </button>
                        <div className="flex justify-end pt-2">
                          <Button type="button" variant="ghost" onClick={() => { setIsCreatingSeason(false); setNewSeasonCountry(''); setNewSeasonTeam(''); setNewSeasonColor('#059669'); setNewSeasonCompetitions([]); setNewCustomCompetition(''); }}>Cancel</Button>
                        </div>
                      </div>
                    );
                  }

                  if (effectiveMode === 'from_previous') {
                    const prevTeamColor = TEAM_THEMES[newSeasonTeam]?.primary ?? newSeasonColor;
                    return (
                      <form onSubmit={handleCreateSeason} className="space-y-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-400 mb-1">Season Name</label>
                          <input
                            type="text"
                            placeholder="e.g., 22/23"
                            className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                            value={newSeasonName}
                            onChange={(e) => setNewSeasonName(e.target.value)}
                            autoFocus
                            required
                          />
                          <p className="text-xs text-gray-500 mt-1">Will be saved as "{newSeasonName || '...'} Season"</p>
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-400 mb-1">Team</label>
                          <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-[#0f0f1a] border border-gray-700/50">
                            <div className="w-4 h-4 rounded-full flex-shrink-0" style={{ backgroundColor: prevTeamColor }} />
                            <span className="text-white font-medium">{TEAM_ENGLISH_NAMES[newSeasonTeam] || newSeasonTeam}</span>
                            {TEAM_ENGLISH_NAMES[newSeasonTeam] && <span className="text-gray-500 text-xs">{newSeasonTeam}</span>}
                          </div>
                        </div>
                        {/* Local competitions - auto-added, shown as read-only tags */}
                        {(() => {
                          const detectedCountry = TEAM_COUNTRY_MAP[newSeasonTeam];
                          const countryData = detectedCountry ? COUNTRIES[detectedCountry] : undefined;
                          const localComps = countryData ? countryData.localCompetitions : [];
                          return localComps.length > 0 ? (
                            <div>
                              <label className="block text-sm font-medium text-gray-400 mb-2">Local Competitions <span className="text-gray-500 font-normal">(auto-added)</span></label>
                              <div className="flex flex-wrap gap-2">
                                {localComps.map(comp => {
                                  const compTheme = getCompetitionTheme(comp);
                                  return (
                                    <span key={comp} className={cn("px-3 py-1.5 rounded-lg text-xs font-medium border", `${compTheme.bg} ${compTheme.border} ${compTheme.color}`)}>
                                      {comp}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          ) : null;
                        })()}
                        {/* European competitions - toggleable */}
                        <div>
                          <label className="block text-sm font-medium text-gray-400 mb-2">
                            European Competitions <span className="text-gray-500 font-normal">(select if participating)</span>
                          </label>
                          <div className="flex flex-wrap gap-2">
                            {EUROPEAN_COMPETITIONS.map(comp => {
                              const compTheme = getCompetitionTheme(comp);
                              return (
                                <button
                                  key={comp}
                                  type="button"
                                  className={cn(
                                    "px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border",
                                    newSeasonCompetitions.includes(comp)
                                      ? `${compTheme.bg} ${compTheme.border} ${compTheme.color}`
                                      : "bg-gray-800/50 border-gray-700/30 text-gray-400 hover:bg-gray-700/50 hover:text-white"
                                  )}
                                  onClick={() => setNewSeasonCompetitions(prev =>
                                    prev.includes(comp) ? prev.filter(c => c !== comp) : [...prev, comp]
                                  )}
                                >
                                  {comp}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        {/* Custom competition */}
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="Add custom competition..."
                            className="flex-1 border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                            value={newCustomCompetition}
                            onChange={(e) => setNewCustomCompetition(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                if (newCustomCompetition.trim() && !newSeasonCompetitions.includes(newCustomCompetition.trim())) {
                                  setNewSeasonCompetitions(prev => [...prev, newCustomCompetition.trim()]);
                                  setNewCustomCompetition('');
                                }
                              }
                            }}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-emerald-400 hover:text-emerald-300 px-2"
                            onClick={() => {
                              if (newCustomCompetition.trim() && !newSeasonCompetitions.includes(newCustomCompetition.trim())) {
                                setNewSeasonCompetitions(prev => [...prev, newCustomCompetition.trim()]);
                                setNewCustomCompetition('');
                              }
                            }}
                          >
                            <Plus className="w-4 h-4" />
                          </Button>
                        </div>
                        {newSeasonCompetitions.filter(c => !ALL_KNOWN_COMPETITIONS.includes(c)).length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {newSeasonCompetitions.filter(c => !ALL_KNOWN_COMPETITIONS.includes(c)).map(c => (
                              <span key={c} className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/20 border border-emerald-500/50 text-emerald-400 text-xs">
                                {c}
                                <button type="button" onClick={() => setNewSeasonCompetitions(prev => prev.filter(x => x !== c))} className="hover:text-white">
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="flex justify-end gap-2 pt-2">
                          <Button type="button" variant="ghost" onClick={() => { setSeasonCreateMode('choose'); setNewSeasonCountry(''); setNewSeasonTeam(''); setNewSeasonColor('#059669'); setNewSeasonCompetitions([]); setNewCustomCompetition(''); }}>Back</Button>
                          <Button
                            type="submit"
                            style={{ backgroundColor: prevTeamColor }}
                          >
                            Create Season
                          </Button>
                        </div>
                      </form>
                    );
                  }

                  // effectiveMode === 'manual'
                  return (
                    <form onSubmit={handleCreateSeason} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">Season Name</label>
                    <input
                      type="text"
                      placeholder="e.g., 22/23"
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                      value={newSeasonName}
                      onChange={(e) => setNewSeasonName(e.target.value)}
                      autoFocus
                      required
                    />
                    <p className="text-xs text-gray-500 mt-1">Will be saved as "{newSeasonName || '...'} Season"</p>
                  </div>
                  {/* Country Selection */}
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">Country</label>
                    <select
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                      value={newSeasonCountry}
                      onChange={(e) => {
                        const country = e.target.value;
                        setNewSeasonCountry(country);
                        setNewSeasonTeam('');
                        // Auto-add local competitions for selected country
                        if (country && COUNTRIES[country]) {
                          setNewSeasonCompetitions(COUNTRIES[country].localCompetitions);
                        } else {
                          setNewSeasonCompetitions([]);
                        }
                      }}
                    >
                      <option value="">Select country...</option>
                      {Object.entries(COUNTRIES).map(([name, data]) => (
                        <option key={name} value={name}>{data.flag} {name}</option>
                      ))}
                      <option value="__other">Other</option>
                    </select>
                  </div>
                  {/* Team Selection */}
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">
                      Team <span className="text-gray-500 font-normal">(optional)</span>
                    </label>
                    {newSeasonCountry && newSeasonCountry !== '__other' && COUNTRIES[newSeasonCountry] ? (
                      <>
                        <select
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={newSeasonTeam}
                          onChange={(e) => {
                            const team = e.target.value;
                            setNewSeasonTeam(team);
                            if (team && TEAM_THEMES[team]) setNewSeasonColor(TEAM_THEMES[team].primary);
                          }}
                        >
                          <option value="">Select team...</option>
                          {COUNTRIES[newSeasonCountry].teams.map(t => (
                            <option key={t} value={t}>{TEAM_ENGLISH_NAMES[t] || t}</option>
                          ))}
                          <option value="__custom">Other team (type name)...</option>
                        </select>
                        {newSeasonTeam === '__custom' && (
                          <input
                            type="text"
                            placeholder="Type team name..."
                            className="w-full mt-2 border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                            onChange={(e) => {
                              if (e.target.value.trim()) setNewSeasonTeam(e.target.value.trim());
                            }}
                          />
                        )}
                      </>
                    ) : (
                      <>
                        <div className="relative">
                          <input
                            type="text"
                            placeholder="Search or type team name..."
                            className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                            value={newSeasonTeam}
                            onChange={(e) => setNewSeasonTeam(e.target.value)}
                            autoComplete="off"
                          />
                          {newSeasonTeam && TEAM_THEMES[newSeasonTeam] && (
                            <div className="absolute right-2 top-1/2 -translate-y-1/2">
                              <div className="w-4 h-4 rounded-full" style={{ backgroundColor: TEAM_THEMES[newSeasonTeam].primary }} />
                            </div>
                          )}
                        </div>
                        {(() => {
                          const q = newSeasonTeam.trim().toLowerCase();
                          if (!q || TEAM_THEMES[newSeasonTeam]) return null;
                          const filtered = ALL_TEAM_NAMES.filter(t =>
                            t.toLowerCase().includes(q) || (TEAM_ENGLISH_NAMES[t] || '').toLowerCase().includes(q) || (TEAM_THEMES[t]?.name_he || '').toLowerCase().includes(q)
                          );
                          return filtered.length > 0 && (
                            <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-gray-700 bg-[#0f0f1a] shadow-xl">
                              {filtered.map(t => (
                                <button
                                  key={t}
                                  type="button"
                                  className="w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors hover:bg-gray-700/50 text-gray-300"
                                  onClick={() => {
                                    setNewSeasonTeam(t);
                                    if (TEAM_THEMES[t]) setNewSeasonColor(TEAM_THEMES[t].primary);
                                    // Auto-detect country and set local competitions
                                    const detectedCountry = TEAM_COUNTRY_MAP[t];
                                    if (detectedCountry && COUNTRIES[detectedCountry]) {
                                      setNewSeasonCountry(detectedCountry);
                                      setNewSeasonCompetitions(COUNTRIES[detectedCountry].localCompetitions);
                                    }
                                  }}
                                >
                                  <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: TEAM_THEMES[t]?.primary }} />
                                  {TEAM_ENGLISH_NAMES[t] || t}
                                  {TEAM_ENGLISH_NAMES[t] && <span className="text-gray-500 text-xs mr-auto">{t}</span>}
                                </button>
                              ))}
                            </div>
                          );
                        })()}
                      </>
                    )}
                    {newSeasonTeam && newSeasonTeam !== '__custom' && TEAM_THEMES[newSeasonTeam] && (
                      <div className="mt-2 flex items-center gap-2 text-sm text-gray-400">
                        <div className="w-4 h-4 rounded-full border border-gray-600" style={{ backgroundColor: TEAM_THEMES[newSeasonTeam].primary }} />
                        Team recognized — site colors will update automatically
                      </div>
                    )}
                    {newSeasonTeam && newSeasonTeam !== '__custom' && !TEAM_THEMES[newSeasonTeam] && (
                      <div className="mt-3 flex items-center gap-3">
                        <label className="text-sm text-gray-400 font-medium whitespace-nowrap">Pick team color:</label>
                        <input
                          type="color"
                          value={newSeasonColor}
                          onChange={(e) => setNewSeasonColor(e.target.value)}
                          className="w-10 h-9 rounded cursor-pointer border border-gray-600 p-0.5 bg-[#0f0f1a]"
                        />
                        <div className="flex items-center gap-2 text-sm text-gray-500">
                          <div className="w-4 h-4 rounded-full border border-gray-600 flex-shrink-0" style={{ backgroundColor: newSeasonColor }} />
                          <span className="font-mono">{newSeasonColor.toUpperCase()}</span>
                        </div>
                      </div>
                    )}
                  </div>
                  {/* Competition Selection */}
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-2">
                      Competitions this season <span className="text-gray-500 font-normal">(select all that apply)</span>
                    </label>
                    {(() => {
                      // Determine which competitions to show
                      const countryData = newSeasonCountry && COUNTRIES[newSeasonCountry];
                      const localComps = countryData ? countryData.localCompetitions : CORE_COMPETITIONS;
                      const displayComps = [...localComps, ...EUROPEAN_COMPETITIONS];
                      return (
                        <>
                          <div className="flex flex-wrap gap-2">
                            {displayComps.map(comp => {
                              const compTheme = getCompetitionTheme(comp);
                              return (
                                <button
                                  key={comp}
                                  type="button"
                                  className={cn(
                                    "px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border",
                                    newSeasonCompetitions.includes(comp)
                                      ? `${compTheme.bg} ${compTheme.border} ${compTheme.color}`
                                      : "bg-gray-800/50 border-gray-700/30 text-gray-400 hover:bg-gray-700/50 hover:text-white"
                                  )}
                                  onClick={() => setNewSeasonCompetitions(prev =>
                                    prev.includes(comp) ? prev.filter(c => c !== comp) : [...prev, comp]
                                  )}
                                >
                                  {comp}
                                </button>
                              );
                            })}
                          </div>
                        </>
                      );
                    })()}
                    {/* Custom competition */}
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Add custom competition..."
                        className="flex-1 border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                        value={newCustomCompetition}
                        onChange={(e) => setNewCustomCompetition(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (newCustomCompetition.trim() && !newSeasonCompetitions.includes(newCustomCompetition.trim())) {
                              setNewSeasonCompetitions(prev => [...prev, newCustomCompetition.trim()]);
                              setNewCustomCompetition('');
                            }
                          }
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-emerald-400 hover:text-emerald-300 px-2"
                        onClick={() => {
                          if (newCustomCompetition.trim() && !newSeasonCompetitions.includes(newCustomCompetition.trim())) {
                            setNewSeasonCompetitions(prev => [...prev, newCustomCompetition.trim()]);
                            setNewCustomCompetition('');
                          }
                        }}
                      >
                        <Plus className="w-4 h-4" />
                      </Button>
                    </div>
                    {newSeasonCompetitions.filter(c => !ALL_KNOWN_COMPETITIONS.includes(c)).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {newSeasonCompetitions.filter(c => !ALL_KNOWN_COMPETITIONS.includes(c)).map(c => (
                          <span key={c} className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/20 border border-emerald-500/50 text-emerald-400 text-xs">
                            {c}
                            <button type="button" onClick={() => setNewSeasonCompetitions(prev => prev.filter(x => x !== c))} className="hover:text-white">
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <Button type="button" variant="ghost" onClick={() => { setIsCreatingSeason(false); setNewSeasonCountry(''); setNewSeasonTeam(''); setNewSeasonColor('#059669'); setNewSeasonCompetitions([]); setNewCustomCompetition(''); }}>Cancel</Button>
                    <Button
                      type="submit"
                      style={{
                        backgroundColor: newSeasonTeam
                          ? (TEAM_THEMES[newSeasonTeam]?.primary ?? newSeasonColor)
                          : undefined
                      }}
                    >
                      Create Season
                    </Button>
                  </div>
                </form>
                  );
                })()}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Edit Match Modal */}
        <AnimatePresence>
          {editingMatch && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4"
              onClick={() => setEditingMatch(null)}
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto"
                onClick={e => e.stopPropagation()}
              >
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-2xl font-bold text-white flex items-center gap-2"><Edit2 className="w-5 h-5" style={{ color: theme.primary }} /> Edit Match Details</h2>
                  <Button variant="ghost" size="sm" onClick={() => setEditingMatch(null)}>
                    <X className="w-5 h-5" />
                  </Button>
                </div>
                
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-gray-400">Opponent</label>
                      <input
                        type="text"
                        className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                        value={editingMatch.opponent}
                        onChange={(e) => setEditingMatch({...editingMatch, opponent: e.target.value})}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-gray-400">Competition</label>
                      <select
                        className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                        value={editingMatch.competition}
                        onChange={(e) => setEditingMatch({...editingMatch, competition: e.target.value})}
                      >
                        {competitions.filter(c => c !== 'All').map(comp => (
                          <option key={comp} value={comp}>{comp}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-gray-400">Match Date</label>
                      <input
                        type="date"
                        className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                        value={editingMatch.match_date || ''}
                        onChange={(e) => setEditingMatch({...editingMatch, match_date: e.target.value})}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-gray-400">Venue</label>
                      <div className="flex gap-1">
                        {[
                          { value: 'home', label: 'Home', Icon: Home },
                          { value: 'away', label: 'Away', Icon: Plane },
                          { value: 'neutral', label: 'Neutral', Icon: MapPin },
                        ].map(v => (
                          <button
                            key={v.value}
                            type="button"
                            className={cn(
                              "flex-1 px-2 py-2 rounded-md text-xs font-semibold border transition-all flex items-center justify-center gap-1",
                              (editingMatch.venue || 'home') === v.value
                                ? v.value === 'home' ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400'
                                  : v.value === 'away' ? 'bg-blue-500/20 border-blue-500 text-blue-400'
                                  : 'bg-gray-500/20 border-gray-500 text-gray-300'
                                : 'bg-[#0f0f1a] border-gray-600 text-gray-500 hover:border-gray-400'
                            )}
                            onClick={() => setEditingMatch({...editingMatch, venue: v.value})}
                          >
                            <v.Icon className="w-3.5 h-3.5" /> {v.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2 relative">
                      <label className="text-sm font-semibold text-gray-400">Opponent Manager</label>
                      <input
                        type="text"
                        placeholder="e.g., José Mourinho"
                        className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none placeholder-gray-500"
                        value={editingMatch.opponent_manager || ''}
                        onChange={(e) => setEditingMatch({...editingMatch, opponent_manager: e.target.value})}
                        onFocus={() => {
                          if (editingMatch.opponent) fetchManagerSuggestions(editingMatch.opponent);
                          setShowManagerSuggestions(true);
                        }}
                        onBlur={() => setTimeout(() => setShowManagerSuggestions(false), 200)}
                      />
                      {showManagerSuggestions && (managerSuggestions.opponentManagers.length > 0 || managerSuggestions.allManagers.length > 0) && (
                        <div className="absolute z-20 w-full mt-1 bg-[#0f0f1a] border border-gray-600 rounded-md shadow-xl max-h-48 overflow-y-auto">
                          {managerSuggestions.opponentManagers.length > 0 && (
                            <>
                              <p className="text-[10px] text-gray-500 uppercase font-semibold px-3 py-1.5 border-b border-gray-800">{editingMatch.opponent} Managers</p>
                              {managerSuggestions.opponentManagers
                                .filter(m => !editingMatch.opponent_manager || m.toLowerCase().includes((editingMatch.opponent_manager || '').toLowerCase()))
                                .map(m => (
                                <button key={m} className="w-full text-left px-3 py-2 text-sm text-white hover:bg-gray-800 transition-colors" onClick={() => { setEditingMatch({...editingMatch, opponent_manager: m}); setShowManagerSuggestions(false); }}>
                                  {m}
                                </button>
                              ))}
                            </>
                          )}
                          {managerSuggestions.allManagers.length > 0 && (
                            <>
                              <p className="text-[10px] text-gray-500 uppercase font-semibold px-3 py-1.5 border-b border-gray-800 border-t">All Managers</p>
                              {managerSuggestions.allManagers
                                .filter(m => !editingMatch.opponent_manager || m.toLowerCase().includes((editingMatch.opponent_manager || '').toLowerCase()))
                                .slice(0, 10)
                                .map(m => (
                                <button key={m} className="w-full text-left px-3 py-2 text-sm text-gray-400 hover:bg-gray-800 hover:text-white transition-colors" onClick={() => { setEditingMatch({...editingMatch, opponent_manager: m}); setShowManagerSuggestions(false); }}>
                                  {m}
                                </button>
                              ))}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-gray-400">Opponent Formation</label>
                      <input
                        type="text"
                        placeholder="e.g., 4-2-3-1"
                        className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none placeholder-gray-500"
                        value={editingMatch.opponent_formation || ''}
                        onChange={(e) => setEditingMatch({...editingMatch, opponent_formation: e.target.value})}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Goals For</label>
                        <input
                          type="number"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.goals_for}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, goals_for: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Goals Against</label>
                        <input
                          type="number"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.goals_against}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, goals_against: e.target.value as any})}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-gray-400">Possession %</label>
                      <input
                        type="number"
                        step="0.1"
                        className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                        value={editingMatch.possession}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setEditingMatch({...editingMatch, possession: e.target.value as any})}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-gray-400">xG</label>
                      <input
                        type="number"
                        step="0.01"
                        className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                        value={editingMatch.xg}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setEditingMatch({...editingMatch, xg: e.target.value as any})}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-gray-400">OPPDA</label>
                      <input
                        type="number"
                        step="0.01"
                        className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                        value={editingMatch.oppda}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setEditingMatch({...editingMatch, oppda: e.target.value as any})}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-gray-400">Shot Conv. %</label>
                      <input
                        type="text"
                        readOnly
                        className="w-full border border-gray-600 bg-[#0f0f1a] text-gray-500 rounded-md px-3 py-2 outline-none cursor-not-allowed"
                        value={editingMatch.total_shots > 0 ? ((editingMatch.goals_for / editingMatch.total_shots) * 100).toFixed(1) + '%' : '0%'}
                        title="Auto-calculated from Goals / Total Shots"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 pt-4 border-t border-gray-700/50">
                    <h3 className="text-lg font-semibold text-white flex items-center gap-2"><Activity className="w-4 h-4" style={{ color: theme.primary }} /> Advanced Stats</h3>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Shots on Target</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.shots_on_target || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, shots_on_target: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Total Shots</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.total_shots || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, total_shots: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Penalties Won</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.penalties_won || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, penalties_won: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Penalties Scored</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.penalties_scored || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, penalties_scored: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Corners</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.corners || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, corners: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Fouls</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.fouls || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, fouls: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Crosses Completed</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.crosses_completed || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, crosses_completed: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Crosses Total</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.crosses_total || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, crosses_total: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Clear Cut Chances</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.clear_cut_chances || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, clear_cut_chances: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Pass Accuracy %</label>
                        <input
                          type="number" step="0.1" min="0" max="100"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.pass_accuracy || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, pass_accuracy: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Woodwork</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.woodwork || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, woodwork: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Final 3rd Passes</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.final_third_passes || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, final_third_passes: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Offsides</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.offsides || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, offsides: e.target.value as any})}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-gray-400">Own Goals</label>
                        <input
                          type="number" min="0"
                          className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                          value={editingMatch.own_goals || 0}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setEditingMatch({...editingMatch, own_goals: e.target.value as any})}
                        />
                      </div>
                    </div>
                  </div>

                  {editingMatch.player_stats && editingMatch.player_stats.length > 0 && (
                    <div className="space-y-4 pt-4 border-t border-gray-700/50">
                      <h3 className="text-lg font-semibold text-white flex items-center gap-2"><Users className="w-4 h-4" style={{ color: theme.primary }} /> Player Stats</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {editingMatch.player_stats.map((stat, index) => (
                          <div key={stat.player_id} className="bg-[#0f0f1a] p-3 rounded-md border border-gray-700/50">
                            <div className="flex items-center gap-3 flex-wrap">
                              <span className="flex-1 font-medium text-gray-200 min-w-[80px]">{stat.name}</span>
                              <button
                                type="button"
                                className="w-5 h-5 rounded-full bg-rose-600/20 border border-rose-600/40 text-rose-400 flex items-center justify-center hover:bg-rose-600/40 transition-colors flex-shrink-0"
                                title={`Remove ${stat.name} from this match`}
                                onClick={() => {
                                  setNotificationModal({
                                    title: 'Confirm Remove',
                                    message: `Remove ${stat.name} from this match?`,
                                    type: 'warning',
                                    showCancel: true,
                                    confirmLabel: 'Remove',
                                    onConfirm: () => {
                                      setNotificationModal(null);
                                      const newStats = (editingMatch.player_stats || []).filter((_, i) => i !== index);
                                      const newGoalEvents = (editingMatch.goal_events || []).filter(ge => ge.player_name !== stat.name);
                                      setEditingMatch({ ...editingMatch, player_stats: newStats, goal_events: newGoalEvents });
                                    },
                                  });
                                }}
                              >
                                <X className="w-3 h-3" />
                              </button>
                              <div className="flex items-center gap-2">
                                <label className="text-xs text-gray-500">Goals</label>
                                <button
                                  type="button"
                                  className="w-5 h-5 rounded bg-gray-700/50 border border-gray-600/40 text-gray-500 flex items-center justify-center hover:bg-rose-600/30 hover:text-rose-400 hover:border-rose-600/40 transition-colors text-[9px] font-bold disabled:opacity-20 disabled:cursor-not-allowed"
                                  disabled={(Number(stat.goals) || 0) === 0}
                                  onClick={() => {
                                    const newStats = [...(editingMatch.player_stats || [])];
                                    newStats[index] = { ...newStats[index], goals: 0 };
                                    const newGoalEvents = (editingMatch.goal_events || []).filter(ge => ge.player_name !== stat.name || ge.is_own_goal);
                                    setEditingMatch({ ...editingMatch, player_stats: newStats, goal_events: newGoalEvents });
                                  }}
                                  title="Reset goals to 0"
                                >0</button>
                                <button
                                  type="button"
                                  className="w-6 h-6 rounded bg-rose-600/20 border border-rose-600/40 text-rose-400 flex items-center justify-center hover:bg-rose-600/30 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                                  disabled={(Number(stat.goals) || 0) === 0}
                                  onClick={() => {
                                    const currentGoals = Number(stat.goals) || 0;
                                    if (currentGoals <= 0) return;
                                    const newStats = [...(editingMatch.player_stats || [])];
                                    newStats[index] = { ...newStats[index], goals: currentGoals - 1 };
                                    // Remove the last goal event for this player
                                    const newGoalEvents = [...(editingMatch.goal_events || [])];
                                    const lastEventIdx = newGoalEvents.map((ge, i) => ({ ge, i })).filter(({ ge }) => ge.player_name === stat.name && !ge.is_own_goal).pop();
                                    if (lastEventIdx !== undefined) {
                                      newGoalEvents.splice(lastEventIdx.i, 1);
                                    }
                                    setEditingMatch({ ...editingMatch, player_stats: newStats, goal_events: newGoalEvents });
                                  }}
                                  title="Remove goal"
                                >
                                  <span className="text-sm font-bold leading-none">−</span>
                                </button>
                                <span className="text-white font-semibold text-sm w-6 text-center">{stat.goals}</span>
                                <button
                                  type="button"
                                  className="w-6 h-6 rounded bg-emerald-600/20 border border-emerald-600/40 text-emerald-400 flex items-center justify-center hover:bg-emerald-600/30 transition-colors"
                                  onClick={() => { setAddingGoalForPlayer({ index, name: stat.name }); setNewGoalMinute(''); }}
                                  title="Add goal"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <div className="flex items-center gap-2">
                                <label className="text-xs text-blue-400">Ast</label>
                                <button
                                  type="button"
                                  className="w-5 h-5 rounded bg-gray-700/50 border border-gray-600/40 text-gray-500 flex items-center justify-center hover:bg-rose-600/30 hover:text-rose-400 hover:border-rose-600/40 transition-colors text-[9px] font-bold disabled:opacity-20 disabled:cursor-not-allowed"
                                  disabled={(Number(stat.assists) || 0) === 0}
                                  onClick={() => {
                                    const newStats = [...(editingMatch.player_stats || [])];
                                    newStats[index] = { ...newStats[index], assists: 0 };
                                    setEditingMatch({ ...editingMatch, player_stats: newStats });
                                  }}
                                  title="Reset assists to 0"
                                >0</button>
                                <button
                                  type="button"
                                  className="w-6 h-6 rounded bg-rose-600/20 border border-rose-600/40 text-rose-400 flex items-center justify-center hover:bg-rose-600/30 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                                  disabled={(Number(stat.assists) || 0) === 0}
                                  onClick={() => {
                                    const newStats = [...(editingMatch.player_stats || [])];
                                    newStats[index] = { ...newStats[index], assists: Math.max(0, (Number(stat.assists) || 0) - 1) };
                                    setEditingMatch({ ...editingMatch, player_stats: newStats });
                                  }}
                                  title="Remove assist"
                                >
                                  <span className="text-sm font-bold leading-none">−</span>
                                </button>
                                <span className="text-white font-semibold text-sm w-6 text-center">{stat.assists}</span>
                                <button
                                  type="button"
                                  className="w-6 h-6 rounded bg-blue-600/20 border border-blue-600/40 text-blue-400 flex items-center justify-center hover:bg-blue-600/30 transition-colors"
                                  onClick={() => setAddingAssistForPlayer(addingAssistForPlayer?.index === index ? null : { index, name: stat.name })}
                                  title="Add assist - choose goal scorer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              {/* Assist attribution picker */}
                              {addingAssistForPlayer?.index === index && (
                                <div className="mt-2 pt-2 border-t border-gray-700/30">
                                  <div className="text-xs text-blue-400 mb-2">Assign assist by {stat.name} to which goal?</div>
                                  {(() => {
                                    const goals = (editingMatch.goal_events || [])
                                      .map((ge, i) => ({ ge, i }))
                                      .filter(({ ge }) => !ge.is_own_goal && !ge.is_penalty && ge.player_name !== stat.name && !ge.assist_player_name)
                                      .sort((a, b) => (a.ge.minute || 0) - (b.ge.minute || 0));
                                    if (goals.length === 0) {
                                      return (
                                        <div className="space-y-2">
                                          <div className="text-[10px] text-gray-500">No unassigned goals available.</div>
                                          <button type="button" className="px-3 py-1.5 rounded bg-blue-600/20 border border-blue-600/40 text-blue-400 text-xs hover:bg-blue-600/30 transition-colors"
                                            onClick={() => {
                                              const newStats = [...(editingMatch.player_stats || [])];
                                              newStats[index] = { ...newStats[index], assists: (Number(stat.assists) || 0) + 1 };
                                              setEditingMatch({ ...editingMatch, player_stats: newStats });
                                              setAddingAssistForPlayer(null);
                                            }}>Add assist anyway</button>
                                        </div>
                                      );
                                    }
                                    return (
                                      <div className="space-y-1 mb-2">
                                        {goals.map(({ ge, i }) => (
                                          <button
                                            key={i}
                                            type="button"
                                            className="w-full flex items-center justify-between p-2 rounded bg-[#1a1a2e] border border-gray-700 hover:border-blue-500/50 text-xs transition-colors"
                                            onClick={() => {
                                              const newStats = [...(editingMatch.player_stats || [])];
                                              newStats[index] = { ...newStats[index], assists: (Number(stat.assists) || 0) + 1 };
                                              const newEvents = [...(editingMatch.goal_events || [])];
                                              const player = (editingMatch.player_stats || []).find(ps => ps.name === stat.name);
                                              newEvents[i] = { ...newEvents[i], assist_player_name: stat.name, assist_player_id: player?.player_id || null };
                                              setEditingMatch({ ...editingMatch, player_stats: newStats, goal_events: newEvents });
                                              setAddingAssistForPlayer(null);
                                            }}
                                          >
                                            <span className="text-gray-300">
                                              <span className="text-white font-bold">{ge.minute}'</span> {ge.player_name}
                                            </span>
                                            <span className="text-blue-400">Assign</span>
                                          </button>
                                        ))}
                                      </div>
                                    );
                                  })()}
                                  <button type="button" className="text-xs text-gray-500 hover:text-white transition-colors" onClick={() => setAddingAssistForPlayer(null)}>Cancel</button>
                                </div>
                              )}
                              <div className="flex items-center gap-2">
                                <label className="text-xs text-amber-400">Rtg</label>
                                <input
                                  type="number"
                                  min="0"
                                  max="10"
                                  step="0.01"
                                  className="w-16 border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-2 py-1 text-sm focus:ring-2 focus:ring-amber-500 outline-none"
                                  value={stat.rating || ''}
                                  placeholder="0"
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) => {
                                    const newStats = [...(editingMatch.player_stats || [])];
                                    newStats[index] = { ...newStats[index], rating: e.target.value as any };
                                    setEditingMatch({...editingMatch, player_stats: newStats});
                                  }}
                                />
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  title="Yellow card"
                                  className={`w-5 h-7 rounded-sm transition-all ${
                                    (stat.yellow_cards || 0) > 0
                                      ? 'bg-yellow-400 shadow-md shadow-yellow-400/30'
                                      : 'bg-yellow-400/20 border border-yellow-400/30 hover:bg-yellow-400/40'
                                  }`}
                                  onClick={() => {
                                    const newStats = [...(editingMatch.player_stats || [])];
                                    const current = Number(stat.yellow_cards) || 0;
                                    newStats[index] = { ...newStats[index], yellow_cards: current > 0 ? 0 : 1 };
                                    setEditingMatch({...editingMatch, player_stats: newStats});
                                  }}
                                />
                                <button
                                  type="button"
                                  title="Red card"
                                  className={`w-5 h-7 rounded-sm transition-all ${
                                    (stat.red_cards || 0) > 0
                                      ? 'bg-rose-500 shadow-md shadow-rose-500/30'
                                      : 'bg-rose-500/20 border border-rose-500/30 hover:bg-rose-500/40'
                                  }`}
                                  onClick={() => {
                                    const newStats = [...(editingMatch.player_stats || [])];
                                    const current = Number(stat.red_cards) || 0;
                                    newStats[index] = { ...newStats[index], red_cards: current > 0 ? 0 : 1 };
                                    setEditingMatch({...editingMatch, player_stats: newStats});
                                  }}
                                />
                              </div>
                            </div>
                            {addingGoalForPlayer?.index === index && !pendingGoalAssist && (
                              <div className="mt-2 pt-2 border-t border-gray-700/30">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs text-gray-400">Minute:</span>
                                  <input
                                    type="number"
                                    min="1"
                                    max="120"
                                    autoFocus
                                    className="w-16 border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-2 py-1 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                                    value={newGoalMinute}
                                    onChange={(e) => setNewGoalMinute(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && newGoalMinute) {
                                        setPendingGoalAssist({ playerIndex: index, playerName: stat.name, minute: Number(newGoalMinute) || 0, isPenalty: false });
                                      } else if (e.key === 'Escape') {
                                        setAddingGoalForPlayer(null);
                                      }
                                    }}
                                  />
                                  <button type="button" className="px-2 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 transition-colors disabled:opacity-40" disabled={!newGoalMinute}
                                    onClick={() => setPendingGoalAssist({ playerIndex: index, playerName: stat.name, minute: Number(newGoalMinute) || 0, isPenalty: false })}>
                                    Next
                                  </button>
                                  <button type="button" className="px-2 py-1 rounded bg-amber-600/80 text-white text-xs font-medium hover:bg-amber-700 transition-colors disabled:opacity-40" disabled={!newGoalMinute}
                                    onClick={() => {
                                      // Penalty - add directly, no assist
                                      const minute = Number(newGoalMinute) || 0;
                                      const newEvent = { player_name: stat.name, minute, is_own_goal: false, is_penalty: true };
                                      const newGoalEvents = [...(editingMatch.goal_events || []), newEvent];
                                      const newStats = [...(editingMatch.player_stats || [])];
                                      newStats[index] = { ...newStats[index], goals: (Number(newStats[index].goals) || 0) + 1 };
                                      setEditingMatch({ ...editingMatch, goal_events: newGoalEvents, player_stats: newStats });
                                      setAddingGoalForPlayer(null); setNewGoalMinute('');
                                    }}>
                                    Penalty
                                  </button>
                                  <button type="button" className="px-2 py-1 rounded text-gray-400 text-xs hover:text-white transition-colors" onClick={() => setAddingGoalForPlayer(null)}>Cancel</button>
                                </div>
                              </div>
                            )}
                            {/* Goal assist picker - shown after entering minute */}
                            {pendingGoalAssist?.playerIndex === index && (
                              <div className="mt-2 pt-2 border-t border-gray-700/30">
                                <div className="text-xs text-emerald-400 mb-2">{pendingGoalAssist.playerName} ({pendingGoalAssist.minute}') — Who assisted?</div>
                                <div className="space-y-1 mb-2">
                                  {(editingMatch.player_stats || []).filter(ps => ps.name !== stat.name).map(ps => (
                                    <button key={ps.player_id} type="button"
                                      className="w-full flex items-center justify-between p-2 rounded bg-[#1a1a2e] border border-gray-700 hover:border-blue-500/50 text-xs transition-colors"
                                      onClick={() => {
                                        const newEvent = { player_name: pendingGoalAssist.playerName, minute: pendingGoalAssist.minute, is_own_goal: false, is_penalty: false, assist_player_name: ps.name, assist_player_id: ps.player_id };
                                        const newGoalEvents = [...(editingMatch.goal_events || []), newEvent];
                                        const newStats = [...(editingMatch.player_stats || [])];
                                        newStats[pendingGoalAssist.playerIndex] = { ...newStats[pendingGoalAssist.playerIndex], goals: (Number(newStats[pendingGoalAssist.playerIndex].goals) || 0) + 1 };
                                        const assistIdx = newStats.findIndex(s => s.player_id === ps.player_id);
                                        if (assistIdx !== -1) newStats[assistIdx] = { ...newStats[assistIdx], assists: (Number(newStats[assistIdx].assists) || 0) + 1 };
                                        setEditingMatch({ ...editingMatch, goal_events: newGoalEvents, player_stats: newStats });
                                        setPendingGoalAssist(null); setAddingGoalForPlayer(null); setNewGoalMinute('');
                                      }}>
                                      <span className="text-gray-300">{ps.name}</span>
                                      <span className="text-blue-400">Assist</span>
                                    </button>
                                  ))}
                                  <button type="button"
                                    className="w-full flex items-center justify-between p-2 rounded bg-[#1a1a2e] border border-gray-700/50 hover:border-gray-500 text-xs transition-colors text-gray-500"
                                    onClick={() => {
                                      const newEvent = { player_name: pendingGoalAssist.playerName, minute: pendingGoalAssist.minute, is_own_goal: false, is_penalty: false };
                                      const newGoalEvents = [...(editingMatch.goal_events || []), newEvent];
                                      const newStats = [...(editingMatch.player_stats || [])];
                                      newStats[pendingGoalAssist.playerIndex] = { ...newStats[pendingGoalAssist.playerIndex], goals: (Number(newStats[pendingGoalAssist.playerIndex].goals) || 0) + 1 };
                                      setEditingMatch({ ...editingMatch, goal_events: newGoalEvents, player_stats: newStats });
                                      setPendingGoalAssist(null); setAddingGoalForPlayer(null); setNewGoalMinute('');
                                    }}>
                                    <span>No Assist</span>
                                  </button>
                                </div>
                                <button type="button" className="text-xs text-gray-500 hover:text-white transition-colors" onClick={() => { setPendingGoalAssist(null); }}>Back</button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                      {/* Add Player Button */}
                      <button
                        type="button"
                        className="w-full mt-3 py-2.5 rounded-lg border-2 border-dashed border-gray-600 text-gray-400 hover:border-emerald-500/50 hover:text-emerald-400 transition-all flex items-center justify-center gap-2 text-sm font-medium"
                        onClick={() => { setIsAddingPlayer(true); setPlayerSearchQuery(''); setNewPlayerName(''); setNewPlayerPosition(''); fetchAllPlayers(); }}
                      >
                        <Plus className="w-4 h-4" /> Add Player
                      </button>

                      {/* Add Player Modal */}
                      {isAddingPlayer && (
                        <div className="mt-3 bg-[#0f0f1a] rounded-lg border border-gray-700/50 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <h4 className="text-sm font-semibold text-white">Add Player to Match</h4>
                            <button type="button" className="text-gray-500 hover:text-white" onClick={() => setIsAddingPlayer(false)}><X className="w-4 h-4" /></button>
                          </div>

                          {/* Search existing players */}
                          <div className="space-y-2">
                            <input
                              type="text"
                              placeholder="Search existing players..."
                              className="w-full border border-gray-600 bg-[#12121c] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                              value={playerSearchQuery}
                              onChange={e => setPlayerSearchQuery(e.target.value)}
                              autoFocus
                            />
                            {playerSearchQuery.trim() && (() => {
                              const existingIds = new Set((editingMatch.player_stats || []).map(s => s.player_id));
                              const filtered = allPlayers.filter(p =>
                                !existingIds.has(p.id) && p.name.toLowerCase().includes(playerSearchQuery.toLowerCase())
                              ).slice(0, 6);
                              return filtered.length > 0 ? (
                                <div className="max-h-40 overflow-y-auto space-y-1 rounded-md border border-gray-700/50 bg-[#12121c] p-1">
                                  {filtered.map(p => (
                                    <button
                                      key={p.id}
                                      type="button"
                                      className="w-full text-left px-3 py-2 rounded-md hover:bg-emerald-500/10 text-sm text-gray-200 flex items-center justify-between transition-colors"
                                      onClick={() => handleAddPlayerToMatch(p.id, p.name, p.position || '')}
                                    >
                                      <span>{p.name}</span>
                                      {p.position && <span className="text-xs text-gray-500">{p.position}</span>}
                                    </button>
                                  ))}
                                </div>
                              ) : null;
                            })()}
                          </div>

                          {/* Divider */}
                          <div className="flex items-center gap-3">
                            <div className="flex-1 border-t border-gray-700/50" />
                            <span className="text-xs text-gray-500">or create new</span>
                            <div className="flex-1 border-t border-gray-700/50" />
                          </div>

                          {/* Create new player */}
                          <div className="space-y-3">
                            <div className="space-y-1">
                              <label className="text-xs text-gray-400">Name *</label>
                              <input
                                type="text"
                                placeholder="Player name"
                                className="w-full border border-gray-600 bg-[#12121c] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                                value={newPlayerName}
                                onChange={e => setNewPlayerName(e.target.value)}
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-xs text-gray-400">Position *</label>
                              <select
                                className="w-full border border-gray-600 bg-[#12121c] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                                value={newPlayerPosition}
                                onChange={e => setNewPlayerPosition(e.target.value)}
                              >
                                <option value="">Select position</option>
                                <option value="Goalkeeper">Goalkeeper</option>
                                <option value="Defender">Defender</option>
                                <option value="Midfielder">Midfielder</option>
                                <option value="Attacker">Attacker</option>
                              </select>
                            </div>
                            <button
                              type="button"
                              className="w-full py-2 rounded-md bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                              disabled={!newPlayerName.trim() || !newPlayerPosition}
                              onClick={() => handleAddPlayerToMatch(null, newPlayerName.trim(), newPlayerPosition)}
                            >
                              Create & Add Player
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Add Player section when no player_stats exist yet */}
                  {(!editingMatch.player_stats || editingMatch.player_stats.length === 0) && (
                    <div className="space-y-4 pt-4 border-t border-gray-700/50">
                      <h3 className="text-lg font-semibold text-white flex items-center gap-2"><Users className="w-4 h-4" style={{ color: theme.primary }} /> Player Stats</h3>
                      <button
                        type="button"
                        className="w-full py-2.5 rounded-lg border-2 border-dashed border-gray-600 text-gray-400 hover:border-emerald-500/50 hover:text-emerald-400 transition-all flex items-center justify-center gap-2 text-sm font-medium"
                        onClick={() => { setIsAddingPlayer(true); setPlayerSearchQuery(''); setNewPlayerName(''); setNewPlayerPosition(''); fetchAllPlayers(); }}
                      >
                        <Plus className="w-4 h-4" /> Add Player
                      </button>

                      {isAddingPlayer && (
                        <div className="bg-[#0f0f1a] rounded-lg border border-gray-700/50 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <h4 className="text-sm font-semibold text-white">Add Player to Match</h4>
                            <button type="button" className="text-gray-500 hover:text-white" onClick={() => setIsAddingPlayer(false)}><X className="w-4 h-4" /></button>
                          </div>
                          <div className="space-y-2">
                            <input
                              type="text"
                              placeholder="Search existing players..."
                              className="w-full border border-gray-600 bg-[#12121c] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                              value={playerSearchQuery}
                              onChange={e => setPlayerSearchQuery(e.target.value)}
                              autoFocus
                            />
                            {playerSearchQuery.trim() && (() => {
                              const existingIds = new Set((editingMatch.player_stats || []).map(s => s.player_id));
                              const filtered = allPlayers.filter(p =>
                                !existingIds.has(p.id) && p.name.toLowerCase().includes(playerSearchQuery.toLowerCase())
                              ).slice(0, 6);
                              return filtered.length > 0 ? (
                                <div className="max-h-40 overflow-y-auto space-y-1 rounded-md border border-gray-700/50 bg-[#12121c] p-1">
                                  {filtered.map(p => (
                                    <button
                                      key={p.id}
                                      type="button"
                                      className="w-full text-left px-3 py-2 rounded-md hover:bg-emerald-500/10 text-sm text-gray-200 flex items-center justify-between transition-colors"
                                      onClick={() => handleAddPlayerToMatch(p.id, p.name, p.position || '')}
                                    >
                                      <span>{p.name}</span>
                                      {p.position && <span className="text-xs text-gray-500">{p.position}</span>}
                                    </button>
                                  ))}
                                </div>
                              ) : null;
                            })()}
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="flex-1 border-t border-gray-700/50" />
                            <span className="text-xs text-gray-500">or create new</span>
                            <div className="flex-1 border-t border-gray-700/50" />
                          </div>
                          <div className="space-y-3">
                            <div className="space-y-1">
                              <label className="text-xs text-gray-400">Name *</label>
                              <input
                                type="text"
                                placeholder="Player name"
                                className="w-full border border-gray-600 bg-[#12121c] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                                value={newPlayerName}
                                onChange={e => setNewPlayerName(e.target.value)}
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-xs text-gray-400">Position *</label>
                              <select
                                className="w-full border border-gray-600 bg-[#12121c] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                                value={newPlayerPosition}
                                onChange={e => setNewPlayerPosition(e.target.value)}
                              >
                                <option value="">Select position</option>
                                <option value="Goalkeeper">Goalkeeper</option>
                                <option value="Defender">Defender</option>
                                <option value="Midfielder">Midfielder</option>
                                <option value="Attacker">Attacker</option>
                              </select>
                            </div>
                            <button
                              type="button"
                              className="w-full py-2 rounded-md bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                              disabled={!newPlayerName.trim() || !newPlayerPosition}
                              onClick={() => handleAddPlayerToMatch(null, newPlayerName.trim(), newPlayerPosition)}
                            >
                              Create & Add Player
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {editingMatch.goal_events && editingMatch.goal_events.length > 0 && (
                    <div className="space-y-4 pt-4 border-t border-gray-700/50">
                      <h3 className="text-lg font-semibold text-white flex items-center gap-2"><Target className="w-4 h-4" style={{ color: theme.primary }} /> Goal Events</h3>
                      <div className="space-y-2">
                        {[...(editingMatch.goal_events || [])].sort((a, b) => (a.minute || 0) - (b.minute || 0)).map((ge, _si) => {
                          const index = editingMatch.goal_events!.indexOf(ge);
                          return (
                          <div key={ge.id || `new-${index}`} className="bg-[#0f0f1a] p-3 rounded-md border border-gray-700/50 space-y-2">
                            <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="number"
                              min="1"
                              max="120"
                              className="w-12 shrink-0 border border-gray-600 bg-[#0f0f1a] text-gray-300 rounded px-1 py-0.5 text-xs font-mono text-center focus:ring-1 focus:ring-emerald-500 outline-none"
                              value={ge.minute || ''}
                              placeholder="-"
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => {
                                const newEvents = [...(editingMatch.goal_events || [])];
                                newEvents[index] = { ...newEvents[index], minute: Number(e.target.value) || 0 };
                                setEditingMatch({...editingMatch, goal_events: newEvents});
                              }}
                            />
                            {ge.is_own_goal ? (
                              <div className="flex-1 min-w-0 flex items-center gap-1">
                                <input
                                  type="text"
                                  className="min-w-0 flex-1 border border-gray-600 bg-[#0f0f1a] text-gray-200 rounded px-1.5 py-0.5 text-sm font-medium focus:ring-1 focus:ring-emerald-500 outline-none"
                                  value={ge.player_name || ''}
                                  placeholder="Player name"
                                  onChange={(e) => {
                                    const newEvents = [...(editingMatch.goal_events || [])];
                                    newEvents[index] = { ...newEvents[index], player_name: e.target.value };
                                    setEditingMatch({...editingMatch, goal_events: newEvents});
                                  }}
                                />
                                <span className="shrink-0 text-rose-400 text-[10px] font-medium">OG</span>
                              </div>
                            ) : (
                              <span className="flex-1 min-w-0 truncate font-medium text-gray-200 text-sm">
                                {ge.player_name || 'Unknown'}
                              </span>
                            )}
                            <button
                              type="button"
                              className={`shrink-0 px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors ${
                                ge.is_penalty
                                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-400'
                                  : 'bg-gray-800/50 border-gray-700 text-gray-500 hover:border-gray-600'
                              }`}
                              onClick={() => {
                                const newEvents = [...(editingMatch.goal_events || [])];
                                newEvents[index] = { ...newEvents[index], is_penalty: !newEvents[index].is_penalty };
                                setEditingMatch({...editingMatch, goal_events: newEvents});
                              }}
                            >
                              {ge.is_penalty ? 'PEN' : 'Play'}
                            </button>
                            {ge.is_own_goal && (
                              <button
                                type="button"
                                className="shrink-0 text-[9px] px-1.5 py-0.5 rounded bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 transition-colors"
                                title="Convert to regular goal"
                                onClick={() => {
                                  const newEvents = [...(editingMatch.goal_events || [])];
                                  newEvents[index] = { ...newEvents[index], is_own_goal: false };
                                  setEditingMatch({...editingMatch, goal_events: newEvents});
                                }}
                              >→Goal</button>
                            )}
                              <button
                                type="button"
                                className="shrink-0 text-gray-600 hover:text-rose-400 transition-colors"
                                title="Remove goal"
                                onClick={() => {
                                  const event = (editingMatch.goal_events || [])[index];
                                  const newEvents = (editingMatch.goal_events || []).filter((_, i) => i !== index);
                                  if (!event.is_own_goal) {
                                    const newStats = [...(editingMatch.player_stats || [])];
                                    const pIdx = newStats.findIndex(ps => ps.name === event.player_name);
                                    if (pIdx !== -1) {
                                      newStats[pIdx] = { ...newStats[pIdx], goals: Math.max(0, (Number(newStats[pIdx].goals) || 0) - 1) };
                                    }
                                    setEditingMatch({ ...editingMatch, goal_events: newEvents, player_stats: newStats });
                                  } else {
                                    setEditingMatch({ ...editingMatch, goal_events: newEvents });
                                  }
                                }}
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                            {/* Assist editor for non-own-goal, non-penalty events */}
                            {!ge.is_own_goal && (
                              <div className="flex items-center gap-2 pl-1">
                                <span className="text-[10px] text-gray-500 uppercase tracking-wider shrink-0 w-12 text-center">Assist:</span>
                                {ge.is_penalty ? (
                                  <span className="text-[10px] text-gray-600 italic">No assist (penalty)</span>
                                ) : (
                                  <select
                                    className="flex-1 bg-[#1a1a2e] border border-gray-700 text-gray-300 rounded px-2 py-1 text-xs focus:ring-1 focus:ring-blue-500 outline-none min-w-0"
                                    value={ge.assist_player_name || ''}
                                    onChange={(e) => {
                                      const newEvents = [...(editingMatch.goal_events || [])];
                                      const selectedName = e.target.value;
                                      const newStats = [...(editingMatch.player_stats || [])];
                                      if (selectedName === '') {
                                        newEvents[index] = { ...newEvents[index], assist_player_name: null, assist_player_id: null };
                                      } else {
                                        const player = newStats.find(ps => ps.name === selectedName);
                                        newEvents[index] = { ...newEvents[index], assist_player_name: selectedName, assist_player_id: player?.player_id || null };
                                      }
                                      setEditingMatch({ ...editingMatch, goal_events: newEvents, player_stats: newStats });
                                    }}
                                  >
                                    <option value="">No assist</option>
                                    {(() => {
                                      // Count how many assists are already assigned in goal events per player
                                      const assignedCounts: Record<string, number> = {};
                                      (editingMatch.goal_events || []).forEach((g, gi) => {
                                        if (g.assist_player_name && gi !== index) assignedCounts[g.assist_player_name] = (assignedCounts[g.assist_player_name] || 0) + 1;
                                      });
                                      return (editingMatch.player_stats || [])
                                        .filter(ps => {
                                          if (ps.name === ge.player_name) return false;
                                          // Show if this player is currently selected for this event
                                          if (ps.name === ge.assist_player_name) return true;
                                          // Show if player has more assists than already assigned
                                          const totalAssists = Number(ps.assists) || 0;
                                          const assigned = assignedCounts[ps.name] || 0;
                                          return totalAssists > assigned;
                                        })
                                        .map(ps => (
                                          <option key={ps.player_id} value={ps.name}>{ps.name}</option>
                                        ));
                                    })()}
                                  </select>
                                )}
                              </div>
                            )}
                          </div>
                        );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Add goal event buttons */}
                  <div className="flex gap-2 pt-3">
                    <button
                      type="button"
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg border border-dashed border-emerald-600/40 text-emerald-400 text-xs font-medium hover:bg-emerald-600/10 transition-colors"
                      onClick={() => { setAddingNewGoalEvent({ isOwnGoal: false }); setNewGoalEventName(''); setNewGoalEventMinute(''); }}
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Goal
                    </button>
                    <button
                      type="button"
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg border border-dashed border-rose-600/40 text-rose-400 text-xs font-medium hover:bg-rose-600/10 transition-colors"
                      onClick={() => { setAddingNewGoalEvent({ isOwnGoal: true }); setNewGoalEventName(''); setNewGoalEventMinute(''); }}
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Own Goal
                    </button>
                  </div>
                  {addingNewGoalEvent && (
                    <div className="mt-2 p-3 bg-[#0f0f1a] rounded-lg border border-gray-700/50 space-y-2">
                      <div className="text-xs font-medium text-gray-300">
                        {addingNewGoalEvent.isOwnGoal ? 'New Own Goal' : 'New Goal'}
                      </div>
                      <div className="flex items-center gap-2">
                        {addingNewGoalEvent.isOwnGoal ? (
                          <input
                            type="text"
                            autoFocus
                            className="flex-1 border border-gray-600 bg-[#1a1a2e] text-white rounded px-2 py-1.5 text-sm focus:ring-1 focus:ring-rose-500 outline-none"
                            placeholder="Player name (who scored the OG)"
                            value={newGoalEventName}
                            onChange={(e) => setNewGoalEventName(e.target.value)}
                          />
                        ) : (
                          <select
                            autoFocus
                            className="flex-1 bg-[#1a1a2e] border border-gray-600 text-white rounded px-2 py-1.5 text-sm focus:ring-1 focus:ring-emerald-500 outline-none"
                            value={newGoalEventName}
                            onChange={(e) => setNewGoalEventName(e.target.value)}
                          >
                            <option value="">Select scorer...</option>
                            {(editingMatch.player_stats || []).map(ps => (
                              <option key={ps.player_id} value={ps.name}>{ps.name}</option>
                            ))}
                          </select>
                        )}
                        <input
                          type="number"
                          min="1"
                          max="120"
                          className="w-16 border border-gray-600 bg-[#1a1a2e] text-white rounded px-2 py-1.5 text-sm text-center focus:ring-1 focus:ring-emerald-500 outline-none"
                          placeholder="Min"
                          value={newGoalEventMinute}
                          onChange={(e) => setNewGoalEventMinute(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && newGoalEventName && newGoalEventMinute) {
                              const newEvent = { player_name: newGoalEventName, minute: Number(newGoalEventMinute) || 0, is_own_goal: addingNewGoalEvent.isOwnGoal, is_penalty: false };
                              const newGoalEvents = [...(editingMatch.goal_events || []), newEvent];
                              const updates: any = { goal_events: newGoalEvents };
                              if (!addingNewGoalEvent.isOwnGoal) {
                                const newStats = [...(editingMatch.player_stats || [])];
                                const pIdx = newStats.findIndex(ps => ps.name === newGoalEventName);
                                if (pIdx !== -1) newStats[pIdx] = { ...newStats[pIdx], goals: (Number(newStats[pIdx].goals) || 0) + 1 };
                                updates.player_stats = newStats;
                              }
                              setEditingMatch({ ...editingMatch, ...updates });
                              setAddingNewGoalEvent(null);
                            } else if (e.key === 'Escape') {
                              setAddingNewGoalEvent(null);
                            }
                          }}
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          className={cn("px-3 py-1.5 rounded text-xs font-medium transition-colors",
                            addingNewGoalEvent.isOwnGoal ? "bg-rose-600 hover:bg-rose-700 text-white" : "bg-emerald-600 hover:bg-emerald-700 text-white")}
                          disabled={!newGoalEventName || !newGoalEventMinute}
                          onClick={() => {
                            if (!newGoalEventName || !newGoalEventMinute) return;
                            const newEvent = { player_name: newGoalEventName, minute: Number(newGoalEventMinute) || 0, is_own_goal: addingNewGoalEvent.isOwnGoal, is_penalty: false };
                            const newGoalEvents = [...(editingMatch.goal_events || []), newEvent];
                            const updates: any = { goal_events: newGoalEvents };
                            if (!addingNewGoalEvent.isOwnGoal) {
                              const newStats = [...(editingMatch.player_stats || [])];
                              const pIdx = newStats.findIndex(ps => ps.name === newGoalEventName);
                              if (pIdx !== -1) newStats[pIdx] = { ...newStats[pIdx], goals: (Number(newStats[pIdx].goals) || 0) + 1 };
                              updates.player_stats = newStats;
                            }
                            setEditingMatch({ ...editingMatch, ...updates });
                            setAddingNewGoalEvent(null);
                          }}
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          className="px-3 py-1.5 rounded text-gray-400 text-xs hover:text-white transition-colors"
                          onClick={() => setAddingNewGoalEvent(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex justify-between pt-4 border-t border-gray-700/50">
                    <Button
                      type="button"
                      variant="outline"
                      className="text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
                      onClick={() => handleDeleteMatch(editingMatch.id)}
                    >
                      <Trash2 className="w-4 h-4 mr-2" /> Delete Match
                    </Button>
                    <div className="flex gap-2">
                      <Button variant="ghost" onClick={() => setEditingMatch(null)}>Cancel</Button>
                      <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={(e) => handleUpdateMatch(e)}>Save Changes</Button>
                    </div>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Monthly Summary Modal */}
        <AnimatePresence>
          {showMonthlySummary && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4"
            >
              <motion.div 
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-3xl max-h-[90vh] overflow-y-auto"
              >
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-2xl font-bold text-white flex items-center gap-2"><Calendar className="w-5 h-5" style={{ color: theme.primary }} /> Monthly Summary</h2>
                  <Button variant="ghost" size="sm" onClick={() => {
                    setShowMonthlySummary(false);
                    setSummaryMonth('');
                    setSummaryStartMonth('');
                    setSummaryEndMonth('');
                    setSummaryExpandedMatchId(null); setSummaryHighlightMatchId(null);
                  }}>
                    <X className="w-5 h-5" />
                  </Button>
                </div>

                <div className="space-y-6">
                  {/* Quick select: Full Season / individual months */}
                  <div className="flex flex-wrap gap-2 mb-2">
                    <button
                      className={cn(
                        "px-3 py-1.5 rounded-lg text-sm font-medium transition-colors border",
                        summaryStartMonth === availableMonths[0] && summaryEndMonth === availableMonths[availableMonths.length - 1]
                          ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-400"
                          : "bg-gray-800/50 border-gray-700/30 text-gray-400 hover:bg-gray-700/50 hover:text-white"
                      )}
                      onClick={() => {
                        if (availableMonths.length > 0) {
                          setSummaryStartMonth(availableMonths[0]);
                          setSummaryMonth(availableMonths[0]);
                          setSummaryEndMonth(availableMonths[availableMonths.length - 1]);
                          setSummaryExpandedMatchId(null); setSummaryHighlightMatchId(null);
                        }
                      }}
                    >
                      Full Season
                    </button>
                    {availableMonths.map(m => (
                      <button
                        key={m}
                        className={cn(
                          "px-3 py-1.5 rounded-lg text-sm font-medium transition-colors border",
                          (summaryStartMonth === m && !summaryEndMonth) || (summaryMonth === m && !summaryEndMonth)
                            ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-400"
                            : "bg-gray-800/50 border-gray-700/30 text-gray-400 hover:bg-gray-700/50 hover:text-white"
                        )}
                        onClick={() => {
                          setSummaryStartMonth(m);
                          setSummaryMonth(m);
                          setSummaryEndMonth('');
                          setSummaryExpandedMatchId(null); setSummaryHighlightMatchId(null);
                        }}
                      >
                        {formatMonthLabel(m)}
                      </button>
                    ))}
                  </div>

                  {/* Range selectors */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-gray-400">Start Month</label>
                      <select
                        className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                        value={summaryStartMonth || summaryMonth}
                        onChange={(e) => {
                          setSummaryStartMonth(e.target.value);
                          setSummaryMonth(e.target.value);
                          setSummaryExpandedMatchId(null); setSummaryHighlightMatchId(null);
                        }}
                      >
                        <option value="">Select month...</option>
                        {availableMonths.map(m => (
                          <option key={m} value={m}>{formatMonthLabel(m)}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-gray-400">End Month (Optional for Range)</label>
                      <select
                        className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500 outline-none"
                        value={summaryEndMonth}
                        onChange={(e) => { setSummaryEndMonth(e.target.value); setSummaryExpandedMatchId(null); setSummaryHighlightMatchId(null); }}
                      >
                        <option value="">—</option>
                        {availableMonths.filter(m => m >= (summaryStartMonth || summaryMonth || '')).map(m => (
                          <option key={m} value={m}>{formatMonthLabel(m)}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {monthlySummary ? (
                    <div className="bg-[#0f0f1a] rounded-xl p-4 sm:p-6 border border-gray-700/50 space-y-6">
                      {/* W/D/L */}
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
                        <div className="bg-gray-800/50 p-3 rounded-lg border border-gray-700/30">
                          <p className="text-xs text-gray-400 uppercase font-bold">Matches</p>
                          <p className="text-2xl font-bold text-white">{monthlySummary.matches}</p>
                        </div>
                        <div className="bg-emerald-500/10 p-3 rounded-lg border border-emerald-500/20">
                          <p className="text-xs text-emerald-400 uppercase font-bold">Wins</p>
                          <p className="text-2xl font-bold text-emerald-400">{monthlySummary.wins}</p>
                        </div>
                        <div className="bg-gray-800/50 p-3 rounded-lg border border-gray-700/30">
                          <p className="text-xs text-gray-400 uppercase font-bold">Draws</p>
                          <p className="text-2xl font-bold text-gray-300">{monthlySummary.draws}</p>
                        </div>
                        <div className="bg-rose-500/10 p-3 rounded-lg border border-rose-500/20">
                          <p className="text-xs text-rose-400 uppercase font-bold">Losses</p>
                          <p className="text-2xl font-bold text-rose-400">{monthlySummary.losses}</p>
                        </div>
                      </div>

                      {/* Core stats */}
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                        <div className="bg-gray-800/50 p-3 rounded-lg border border-gray-700/30 flex justify-between items-center">
                          <span className="text-gray-400 text-sm">Goals For</span>
                          <span className="text-lg font-bold text-emerald-400">{monthlySummary.goalsFor}</span>
                        </div>
                        <div className="bg-gray-800/50 p-3 rounded-lg border border-gray-700/30 flex justify-between items-center">
                          <span className="text-gray-400 text-sm">Goals Against</span>
                          <span className="text-lg font-bold text-rose-400">{monthlySummary.goalsAgainst}</span>
                        </div>
                        <div className="bg-gray-800/50 p-3 rounded-lg border border-gray-700/30 flex justify-between items-center">
                          <span className="text-gray-400 text-sm">Clean Sheets</span>
                          <span className="text-lg font-bold text-blue-400">{monthlySummary.cleanSheets}</span>
                        </div>
                        <div className="bg-gray-800/50 p-3 rounded-lg border border-gray-700/30 flex justify-between items-center">
                          <span className="text-gray-400 text-sm">Avg Possession</span>
                          <span className="text-lg font-bold text-blue-400">{monthlySummary.avgPossession}%</span>
                        </div>
                        <div className="bg-gray-800/50 p-3 rounded-lg border border-gray-700/30 flex justify-between items-center">
                          <span className="text-gray-400 text-sm">Avg xG</span>
                          <span className="text-lg font-bold text-amber-400">{monthlySummary.avgXg}</span>
                        </div>
                        <div className="bg-gray-800/50 p-3 rounded-lg border border-gray-700/30 flex justify-between items-center">
                          <span className="text-gray-400 text-sm">Avg OPPDA</span>
                          <span className="text-lg font-bold text-purple-400">{monthlySummary.avgOppda}</span>
                        </div>
                      </div>

                      {/* Advanced stats */}
                      <div>
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Advanced Stats</p>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                          <div className="bg-gray-800/30 p-2 rounded-lg text-center">
                            <p className="text-xs text-gray-500">Shot Conv.</p>
                            <p className="font-semibold text-white text-sm">{monthlySummary.avgShotConversion}%</p>
                          </div>
                          <div className="bg-gray-800/30 p-2 rounded-lg text-center">
                            <p className="text-xs text-gray-500">Shots on Target</p>
                            <p className="font-semibold text-white text-sm">{monthlySummary.shotsOnTarget}/{monthlySummary.totalShots}</p>
                          </div>
                          <div className="bg-gray-800/30 p-2 rounded-lg text-center">
                            <p className="text-xs text-gray-500">Pass Accuracy</p>
                            <p className="font-semibold text-white text-sm">{monthlySummary.avgPassAccuracy}%</p>
                          </div>
                          <div className="bg-gray-800/30 p-2 rounded-lg text-center">
                            <p className="text-xs text-gray-500">Clear Cut Chances</p>
                            <p className="font-semibold text-white text-sm">{monthlySummary.totalClearCutChances}</p>
                          </div>
                          <div className="bg-gray-800/30 p-2 rounded-lg text-center">
                            <p className="text-xs text-gray-500">Penalties</p>
                            <p className="font-semibold text-white text-sm">{monthlySummary.totalPenaltiesScored}/{monthlySummary.totalPenaltiesWon}</p>
                          </div>
                          <div className="bg-gray-800/30 p-2 rounded-lg text-center">
                            <p className="text-xs text-gray-500">Corners</p>
                            <p className="font-semibold text-white text-sm">{monthlySummary.totalCorners}</p>
                          </div>
                          <div className="bg-gray-800/30 p-2 rounded-lg text-center">
                            <p className="text-xs text-gray-500">Fouls</p>
                            <p className="font-semibold text-white text-sm">{monthlySummary.totalFouls}</p>
                          </div>
                          <div className="bg-gray-800/30 p-2 rounded-lg text-center">
                            <p className="text-xs text-gray-500">Woodwork</p>
                            <p className="font-semibold text-white text-sm">{monthlySummary.totalWoodwork}</p>
                          </div>
                          <div className="bg-gray-800/30 p-2 rounded-lg text-center">
                            <p className="text-xs text-gray-500">Offsides</p>
                            <p className="font-semibold text-white text-sm">{monthlySummary.totalOffsides}</p>
                          </div>
                        </div>
                      </div>

                      {/* Top Scorers & Assisters */}
                      {(monthlySummary.topScorers.length > 0 || monthlySummary.topAssisters.length > 0) && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {monthlySummary.topScorers.length > 0 && (
                            <div className="bg-gray-800/30 rounded-lg border border-gray-700/30 overflow-hidden">
                              <p className="text-xs font-semibold text-gray-400 uppercase px-3 py-2 border-b border-gray-700/30">Top Scorers</p>
                              {monthlySummary.topScorers.map((s, i) => (
                                <div key={s.name} className="px-3 py-1.5 flex items-center justify-between text-sm border-b border-gray-800/50 last:border-0 hover:bg-white/5 cursor-pointer" onClick={() => navigateToPlayer(s.name)}>
                                  <span className="text-gray-300"><span className="text-gray-500 w-5 inline-block">{i + 1}.</span> {s.name}</span>
                                  <span className="font-bold text-emerald-400">{s.goals}</span>
                                </div>
                              ))}
                            </div>
                          )}
                          {monthlySummary.topAssisters.length > 0 && (
                            <div className="bg-gray-800/30 rounded-lg border border-gray-700/30 overflow-hidden">
                              <p className="text-xs font-semibold text-gray-400 uppercase px-3 py-2 border-b border-gray-700/30">Top Assisters</p>
                              {monthlySummary.topAssisters.map((s, i) => (
                                <div key={s.name} className="px-3 py-1.5 flex items-center justify-between text-sm border-b border-gray-800/50 last:border-0 hover:bg-white/5 cursor-pointer" onClick={() => navigateToPlayer(s.name)}>
                                  <span className="text-gray-300"><span className="text-gray-500 w-5 inline-block">{i + 1}.</span> {s.name}</span>
                                  <span className="font-bold text-blue-400">{s.assists}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Best Match, Worst Match, Player of the Month/Season */}
                      {(monthlySummary.best || monthlySummary.playerOfTheMonth) && (() => {
                        const matchesWithDates = matches.filter(m => m.match_date);
                        const isFullSeason = monthlySummary.matchList.length === matchesWithDates.length && matchesWithDates.length > 0;
                        return (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          {monthlySummary.best && (() => {
                            const bm = monthlySummary.best;
                            const isBestExpanded = summaryHighlightMatchId === bm.id;
                            return (
                            <div
                              className="bg-emerald-500/5 rounded-lg border border-emerald-500/20 p-4 cursor-pointer hover:bg-emerald-500/10 transition-colors"
                              onClick={() => { setShowMonthlySummary(false); setViewingMatchId(bm.id); }}
                            >
                              <div className="flex items-center justify-between mb-3">
                                <div className="flex items-center gap-2">
                                  <Trophy className="w-4 h-4 text-emerald-400" />
                                  <p className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">Best Match</p>
                                </div>
                                {isBestExpanded ? <ChevronUp className="w-4 h-4 text-emerald-400/50" /> : <ChevronDown className="w-4 h-4 text-emerald-400/50" />}
                              </div>
                              <div className="text-center space-y-1">
                                <p className="text-lg font-bold text-white">{bm.goals_for}–{bm.goals_against}</p>
                                <p className="text-sm text-gray-300">{bm.opponent}</p>
                                <p className={cn("text-xs", getCompetitionTheme(bm.competition).color)}>{bm.competition}</p>
                                {bm.match_date && <p className="text-xs text-gray-600">{new Date(bm.match_date + 'T00:00:00').toLocaleDateString('en-GB')}</p>}
                              </div>
                              {isBestExpanded && (
                                <div className="mt-3 pt-3 border-t border-emerald-500/20 space-y-2">
                                  <div className="grid grid-cols-2 gap-2 text-center">
                                    <div className="bg-gray-800/30 rounded-lg p-1.5"><p className="text-[10px] text-gray-500">Possession</p><p className="text-sm font-semibold text-white">{bm.possession}%</p></div>
                                    <div className="bg-gray-800/30 rounded-lg p-1.5"><p className="text-[10px] text-gray-500">xG</p><p className="text-sm font-semibold text-white">{bm.xg}</p></div>
                                    <div className="bg-gray-800/30 rounded-lg p-1.5"><p className="text-[10px] text-gray-500">OPPDA</p><p className="text-sm font-semibold text-white">{bm.oppda}</p></div>
                                    <div className="bg-gray-800/30 rounded-lg p-1.5"><p className="text-[10px] text-gray-500">Shot Conv.</p><p className="text-sm font-semibold text-white">{bm.total_shots > 0 ? ((bm.goals_for / bm.total_shots) * 100).toFixed(1) : '0'}%</p></div>
                                  </div>
                                  {bm.scorers && bm.scorers.length > 0 && (
                                    <div className="flex flex-wrap justify-center gap-1 pt-1">
                                      <span className="text-[10px] text-gray-500 mr-1">Scorers:</span>
                                      {bm.scorers.map((s, i) => (
                                        <span key={i} className="text-xs text-emerald-400">{getLastName(s.name)}{s.goals > 1 ? ` (${s.goals})` : ''}</span>
                                      ))}
                                    </div>
                                  )}
                                  {bm.player_stats && bm.player_stats.length > 0 && (
                                    <div className="pt-1">
                                      <p className="text-[10px] text-gray-500 mb-1">Player Ratings</p>
                                      <div className="flex flex-wrap gap-1 justify-center">
                                        {bm.player_stats.filter(p => p.rating > 0).sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 5).map(p => (
                                          <span key={p.player_id} className="text-[10px] px-1.5 py-0.5 rounded bg-gray-800/50 text-gray-300">
                                            {getLastName(p.name)} <span className={cn("font-bold", getRatingColor(p.rating || 0))}>{p.rating?.toFixed(1)}</span>
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                            );
                          })()}
                          {monthlySummary.worst && monthlySummary.matchList.length > 1 && (() => {
                            const wm = monthlySummary.worst;
                            const isWorstExpanded = summaryHighlightMatchId === wm.id;
                            return (
                            <div
                              className="bg-rose-500/5 rounded-lg border border-rose-500/20 p-4 cursor-pointer hover:bg-rose-500/10 transition-colors"
                              onClick={() => { setShowMonthlySummary(false); setViewingMatchId(wm.id); }}
                            >
                              <div className="flex items-center justify-between mb-3">
                                <div className="flex items-center gap-2">
                                  <TrendingUp className="w-4 h-4 text-rose-400 rotate-180" />
                                  <p className="text-xs font-semibold text-rose-400 uppercase tracking-wider">Worst Match</p>
                                </div>
                                {isWorstExpanded ? <ChevronUp className="w-4 h-4 text-rose-400/50" /> : <ChevronDown className="w-4 h-4 text-rose-400/50" />}
                              </div>
                              <div className="text-center space-y-1">
                                <p className="text-lg font-bold text-white">{wm.goals_for}–{wm.goals_against}</p>
                                <p className="text-sm text-gray-300">{wm.opponent}</p>
                                <p className={cn("text-xs", getCompetitionTheme(wm.competition).color)}>{wm.competition}</p>
                                {wm.match_date && <p className="text-xs text-gray-600">{new Date(wm.match_date + 'T00:00:00').toLocaleDateString('en-GB')}</p>}
                              </div>
                              {isWorstExpanded && (
                                <div className="mt-3 pt-3 border-t border-rose-500/20 space-y-2">
                                  <div className="grid grid-cols-2 gap-2 text-center">
                                    <div className="bg-gray-800/30 rounded-lg p-1.5"><p className="text-[10px] text-gray-500">Possession</p><p className="text-sm font-semibold text-white">{wm.possession}%</p></div>
                                    <div className="bg-gray-800/30 rounded-lg p-1.5"><p className="text-[10px] text-gray-500">xG</p><p className="text-sm font-semibold text-white">{wm.xg}</p></div>
                                    <div className="bg-gray-800/30 rounded-lg p-1.5"><p className="text-[10px] text-gray-500">OPPDA</p><p className="text-sm font-semibold text-white">{wm.oppda}</p></div>
                                    <div className="bg-gray-800/30 rounded-lg p-1.5"><p className="text-[10px] text-gray-500">Shot Conv.</p><p className="text-sm font-semibold text-white">{wm.total_shots > 0 ? ((wm.goals_for / wm.total_shots) * 100).toFixed(1) : '0'}%</p></div>
                                  </div>
                                  {wm.scorers && wm.scorers.length > 0 && (
                                    <div className="flex flex-wrap justify-center gap-1 pt-1">
                                      <span className="text-[10px] text-gray-500 mr-1">Scorers:</span>
                                      {wm.scorers.map((s, i) => (
                                        <span key={i} className="text-xs text-rose-400">{getLastName(s.name)}{s.goals > 1 ? ` (${s.goals})` : ''}</span>
                                      ))}
                                    </div>
                                  )}
                                  {wm.player_stats && wm.player_stats.length > 0 && (
                                    <div className="pt-1">
                                      <p className="text-[10px] text-gray-500 mb-1">Player Ratings</p>
                                      <div className="flex flex-wrap gap-1 justify-center">
                                        {wm.player_stats.filter(p => p.rating > 0).sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 5).map(p => (
                                          <span key={p.player_id} className="text-[10px] px-1.5 py-0.5 rounded bg-gray-800/50 text-gray-300">
                                            {getLastName(p.name)} <span className={cn("font-bold", getRatingColor(p.rating || 0))}>{p.rating?.toFixed(1)}</span>
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                            );
                          })()}
                          {monthlySummary.playerOfTheMonth && (
                            <div className="bg-amber-500/5 rounded-lg border border-amber-500/20 p-4">
                              <div className="flex items-center gap-2 mb-3">
                                <Star className="w-4 h-4 text-amber-400" />
                                <p className="text-xs font-semibold text-amber-400 uppercase tracking-wider">{isFullSeason ? 'Player of the Season' : 'Player of the Month'}</p>
                              </div>
                              <div className="text-center space-y-1">
                                <p className="text-lg font-bold text-white cursor-pointer hover:underline" onClick={() => navigateToPlayer(monthlySummary.playerOfTheMonth!.name)}>{monthlySummary.playerOfTheMonth.name}</p>
                                <div className="flex justify-center gap-3 text-sm">
                                  {monthlySummary.playerOfTheMonth.goals > 0 && (
                                    <span className="text-emerald-400 font-semibold">{monthlySummary.playerOfTheMonth.goals} goals</span>
                                  )}
                                  {monthlySummary.playerOfTheMonth.assists > 0 && (
                                    <span className="text-blue-400 font-semibold">{monthlySummary.playerOfTheMonth.assists} assists</span>
                                  )}
                                </div>
                                {monthlySummary.playerOfTheMonth.avgRating && (
                                  <p className="text-xs text-gray-500">Avg Rating: <span className="text-amber-400 font-semibold">{monthlySummary.playerOfTheMonth.avgRating}</span></p>
                                )}
                                <p className="text-xs text-gray-600">{monthlySummary.playerOfTheMonth.matches} matches</p>
                              </div>
                            </div>
                          )}
                        </div>
                        );
                      })()}

                      {/* Match List */}
                      <div>
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">All Matches</p>
                        <div className="bg-gray-800/20 rounded-lg border border-gray-700/30 divide-y divide-gray-800/80">
                          {monthlySummary.matchList.map(match => {
                            const result = match.goals_for > match.goals_against ? 'W' : match.goals_for < match.goals_against ? 'L' : 'D';
                            const resultColor = result === 'W' ? 'text-emerald-400 bg-emerald-500/15 border-emerald-500/20' : result === 'L' ? 'text-rose-400 bg-rose-500/15 border-rose-500/20' : 'text-gray-400 bg-gray-700/50 border-gray-600/30';
                            const isExpanded = summaryExpandedMatchId === match.id;
                            return (
                              <div key={match.id} id={`summary-match-${match.id}`}>
                                <div
                                  className="px-3 py-2 hover:bg-gray-800/40 cursor-pointer flex items-center justify-between"
                                  onClick={() => { setShowMonthlySummary(false); setViewingMatchId(match.id); }}
                                >
                                  <div className="flex items-center gap-2 flex-1 min-w-0">
                                    <span className={`text-xs font-bold px-1.5 py-0.5 rounded border flex-shrink-0 ${resultColor}`}>{result}</span>
                                    <span className="text-xs text-gray-500 w-16 flex-shrink-0">{match.match_date ? new Date(match.match_date + 'T00:00:00').toLocaleDateString('en-GB') : '—'}</span>
                                    <span className="font-bold text-sm flex-shrink-0" style={{ color: theme.primary }}>{match.goals_for}–{match.goals_against}</span>
                                    <span className="text-sm text-gray-300 truncate">{match.opponent}</span>
                                    <span className={cn("text-xs font-medium px-1.5 py-0.5 rounded border flex-shrink-0 hidden sm:block", getCompetitionTheme(match.competition).bg, getCompetitionTheme(match.competition).border, getCompetitionTheme(match.competition).color)}>{match.competition}</span>
                                  </div>
                                  {isExpanded ? <ChevronUp className="w-4 h-4 text-gray-500 flex-shrink-0" /> : <ChevronDown className="w-4 h-4 text-gray-500 flex-shrink-0" />}
                                </div>
                                {isExpanded && (
                                  <div className="bg-[#0d0d18] px-3 py-3 space-y-3">
                                    <div className={cn("sm:hidden text-xs mb-1", getCompetitionTheme(match.competition).color)}>{match.competition}</div>
                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-center">
                                      <div className="bg-gray-800/30 rounded-lg p-2">
                                        <p className="text-xs text-gray-500">Possession</p>
                                        <p className="font-semibold text-white text-sm">{match.possession}%</p>
                                      </div>
                                      <div className="bg-gray-800/30 rounded-lg p-2">
                                        <p className="text-xs text-gray-500">xG</p>
                                        <p className="font-semibold text-white text-sm">{match.xg}</p>
                                      </div>
                                      <div className="bg-gray-800/30 rounded-lg p-2">
                                        <p className="text-xs text-gray-500">OPPDA</p>
                                        <p className="font-semibold text-white text-sm">{match.oppda}</p>
                                      </div>
                                      <div className="bg-gray-800/30 rounded-lg p-2">
                                        <p className="text-xs text-gray-500">Shot Conv.</p>
                                        <p className="font-semibold text-white text-sm">{match.total_shots > 0 ? ((match.goals_for / match.total_shots) * 100).toFixed(1) : '0'}%</p>
                                      </div>
                                    </div>
                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-center">
                                      <div className="text-center">
                                        <p className="text-xs text-gray-500">Shots on Target</p>
                                        <p className="font-semibold text-white text-sm">{match.shots_on_target || 0}/{match.total_shots || 0}</p>
                                      </div>
                                      <div className="text-center">
                                        <p className="text-xs text-gray-500">Penalties</p>
                                        <p className="font-semibold text-white text-sm">{match.penalties_scored || 0}/{match.penalties_won || 0}</p>
                                      </div>
                                      <div className="text-center">
                                        <p className="text-xs text-gray-500">Corners</p>
                                        <p className="font-semibold text-white text-sm">{match.corners || 0}</p>
                                      </div>
                                      <div className="text-center">
                                        <p className="text-xs text-gray-500">Fouls</p>
                                        <p className="font-semibold text-white text-sm">{match.fouls || 0}</p>
                                      </div>
                                      <div className="text-center">
                                        <p className="text-xs text-gray-500">Crossing</p>
                                        <p className="font-semibold text-white text-sm">{match.crosses_total > 0 ? `${((match.crosses_completed / match.crosses_total) * 100).toFixed(1)}%` : '-'}</p>
                                      </div>
                                      <div className="text-center">
                                        <p className="text-xs text-gray-500">Clear Cut Chances</p>
                                        <p className="font-semibold text-white text-sm">{match.clear_cut_chances || 0}</p>
                                      </div>
                                      <div className="text-center">
                                        <p className="text-xs text-gray-500">Pass Accuracy</p>
                                        <p className="font-semibold text-white text-sm">{match.pass_accuracy ? `${match.pass_accuracy}%` : '-'}</p>
                                      </div>
                                      <div className="text-center">
                                        <p className="text-xs text-gray-500">Woodwork</p>
                                        <p className="font-semibold text-white text-sm">{match.woodwork || 0}</p>
                                      </div>
                                    </div>
                                    {match.player_stats && match.player_stats.length > 0 && (
                                      <div className="flex flex-wrap gap-1 pt-2 border-t border-gray-800">
                                        <span className="text-xs text-gray-500 mr-1">Players:</span>
                                        {match.player_stats.map(ps => {
                                          const penGoals = match.goal_events?.filter(ge => ge.player_name === ps.name && ge.is_penalty).length || 0;
                                          return (
                                            <span key={ps.player_id} className="text-xs bg-gray-800/50 border border-gray-700/50 px-2 py-0.5 rounded text-gray-300 cursor-pointer hover:bg-gray-700/50 transition-colors" onClick={() => navigateToPlayer(ps.name)}>
                                              {ps.name}
                                              {ps.goals > 0 && <span className="text-emerald-400 font-bold ml-1">G{ps.goals}{penGoals > 0 ? <span className="text-amber-400 font-normal ml-0.5">({penGoals}P)</span> : ''}</span>}
                                              {ps.assists > 0 && <span className="text-blue-400 font-bold ml-1">A{ps.assists}</span>}
                                            </span>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-12 text-gray-500 bg-[#0f0f1a] rounded-xl border border-dashed border-gray-700/50">
                      <Calendar className="w-12 h-12 mx-auto mb-2 opacity-20" />
                      <p>Select a month to see the summary</p>
                    </div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Season Review Summary Modal */}
        <AnimatePresence>
          {showSeasonSummary && seasonSummaryData && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4"
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-4 sm:p-6 w-full max-w-3xl max-h-[90vh] overflow-y-auto"
              >
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
                    <Award className="w-5 h-5 text-amber-400" /> Season Review
                  </h2>
                  <Button variant="ghost" size="sm" onClick={() => setShowSeasonSummary(false)}>
                    <X className="w-5 h-5" />
                  </Button>
                </div>

                {/* Trophies Section */}
                <div className="mb-6">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-base font-bold text-amber-400 flex items-center gap-2">
                      <Trophy className="w-4 h-4" /> Trophies & Results
                    </h3>
                    <Button variant="ghost" size="sm" className="text-emerald-400 hover:text-emerald-300 text-xs" onClick={() => setShowTrophyForm(true)}>
                      <Plus className="w-3.5 h-3.5 mr-1" /> Add Result
                    </Button>
                  </div>
                  {seasonTrophies.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {seasonTrophies.map(t => {
                        const isWinner = t.result === 'winner' || t.result === 'position-1';
                        const isRunnerUp = t.result === 'runner-up' || t.result === 'position-2';
                        const position = t.result.startsWith('position-') ? t.result.split('-')[1] : null;
                        return (
                        <div key={t.id} className={cn(
                          "flex items-center gap-3 p-3 rounded-lg border",
                          isWinner ? "bg-amber-500/10 border-amber-500/30" :
                          isRunnerUp ? "bg-gray-400/10 border-gray-400/30" :
                          t.result === 'position-3' ? "bg-orange-500/10 border-orange-500/30" :
                          t.result === 'qualified' ? "bg-emerald-500/10 border-emerald-500/30" :
                          t.result === 'not-qualified' ? "bg-rose-500/10 border-rose-500/30" :
                          "bg-[#0f0f1a] border-gray-800/50"
                        )}>
                          <div className="flex items-center justify-center w-8 h-8 flex-shrink-0">
                            {isWinner ? <Trophy className="w-6 h-6 text-amber-400" /> :
                             isRunnerUp ? <Medal className="w-6 h-6 text-gray-300" /> :
                             t.result === 'position-3' ? <Medal className="w-6 h-6 text-orange-400" /> :
                             t.result === 'qualified' ? <Check className="w-6 h-6 text-emerald-400" /> :
                             t.result === 'not-qualified' ? <X className="w-6 h-6 text-rose-400" /> :
                             position ? <span className="text-base font-bold text-gray-300">#{position}</span> :
                             <Medal className="w-6 h-6 text-gray-500" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className={cn("text-sm font-bold truncate", getCompetitionTheme(t.competition).color)}>{t.competition}</div>
                            <div className="text-xs text-gray-400 capitalize">{t.result === 'position-1' ? 'Winner' : t.result.startsWith('position-') ? `${t.result.split('-')[1]}${['1','21'].includes(t.result.split('-')[1]) ? 'st' : ['2','22'].includes(t.result.split('-')[1]) ? 'nd' : ['3','23'].includes(t.result.split('-')[1]) ? 'rd' : 'th'} Place` : (CUP_RESULT_LABEL[t.result] || t.result.replace(/-/g, ' '))}</div>
                            {t.details && <div className="text-xs text-gray-500 mt-0.5 truncate">{t.details}</div>}
                          </div>
                          <div className="flex gap-1 flex-shrink-0">
                            <button onClick={() => { setEditingTrophy(t); setEditTrophyResult(t.result); setEditTrophyDetails(t.details || ''); }} className="text-gray-600 hover:text-blue-400 transition-colors">
                              <Edit2 className="w-3 h-3" />
                            </button>
                            <button onClick={() => handleDeleteTrophy(t.id)} className="text-gray-600 hover:text-red-400 transition-colors">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-center py-6 text-gray-500 bg-[#0f0f1a] rounded-xl border border-dashed border-gray-700/50">
                      <Trophy className="w-8 h-8 mx-auto mb-2 opacity-20" />
                      <p className="text-sm">No results added yet</p>
                      <p className="text-xs text-gray-600 mt-1">Click "Add Result" to record your competition finishes</p>
                    </div>
                  )}
                </div>

                {/* Best Players Awards */}
                {seasonSummaryData.current && (
                  <div className="mb-6">
                    <h3 className="text-base font-bold text-white mb-3 flex items-center gap-2">
                      <Star className="w-4 h-4 text-amber-400" /> Season Awards
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {seasonSummaryData.current.topScorer && (
                        <div className="bg-[#0f0f1a] border border-gray-800/50 rounded-lg p-3 text-center">
                          <div className="text-amber-400 text-xs font-bold mb-1">Top Scorer</div>
                          <div className="text-base font-bold text-white truncate cursor-pointer hover:text-emerald-400 transition-colors" onClick={() => { setShowSeasonSummary(false); navigateToPlayer(seasonSummaryData.current.topScorer.name); }}>
                            {seasonSummaryData.current.topScorer.name}
                          </div>
                          <div className="text-lg font-bold mt-1" style={{ color: theme.primary }}>{seasonSummaryData.current.topScorer.goals} goals</div>
                        </div>
                      )}
                      {seasonSummaryData.current.topAssister && (
                        <div className="bg-[#0f0f1a] border border-gray-800/50 rounded-lg p-3 text-center">
                          <div className="text-blue-400 text-xs font-bold mb-1">Top Assister</div>
                          <div className="text-base font-bold text-white truncate cursor-pointer hover:text-emerald-400 transition-colors" onClick={() => { setShowSeasonSummary(false); navigateToPlayer(seasonSummaryData.current.topAssister.name); }}>
                            {seasonSummaryData.current.topAssister.name}
                          </div>
                          <div className="text-lg font-bold text-blue-400 mt-1">{seasonSummaryData.current.topAssister.assists} assists</div>
                        </div>
                      )}
                      {seasonSummaryData.current.topRated && (
                        <div className="bg-[#0f0f1a] border border-gray-800/50 rounded-lg p-3 text-center">
                          <div className="text-purple-400 text-xs font-bold mb-1">Highest Avg Rating</div>
                          <div className="text-base font-bold text-white truncate cursor-pointer hover:text-emerald-400 transition-colors" onClick={() => { setShowSeasonSummary(false); navigateToPlayer(seasonSummaryData.current.topRated.name); }}>
                            {seasonSummaryData.current.topRated.name}
                          </div>
                          <div className="text-lg font-bold text-purple-400 mt-1">{seasonSummaryData.current.topRated.avgRating}</div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Season Stats */}
                {seasonSummaryData.current && (
                  <div className="mb-6">
                    <h3 className="text-base font-bold text-white mb-3 flex items-center gap-2">
                      <Activity className="w-4 h-4" style={{ color: theme.primary }} /> Season Overview
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { label: 'Matches', value: seasonSummaryData.current.totalMatches },
                        { label: 'Wins', value: seasonSummaryData.current.wins, color: 'text-emerald-400' },
                        { label: 'Draws', value: seasonSummaryData.current.draws, color: 'text-gray-400' },
                        { label: 'Losses', value: seasonSummaryData.current.losses, color: 'text-red-400' },
                        { label: 'Goals For', value: seasonSummaryData.current.goalsFor },
                        { label: 'Goals Against', value: seasonSummaryData.current.goalsAgainst },
                        { label: 'Clean Sheets', value: seasonSummaryData.current.cleanSheets },
                        { label: 'Win Rate', value: `${seasonSummaryData.current.winRate.toFixed(1)}%` },
                      ].map(stat => (
                        <div key={stat.label} className="bg-[#0f0f1a] border border-gray-800/50 rounded-lg p-2.5 text-center">
                          <div className="text-[10px] text-gray-500 uppercase tracking-wider">{stat.label}</div>
                          <div className={cn("text-lg font-bold", stat.color || 'text-white')}>{stat.value}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Comparison to Previous Season */}
                {seasonSummaryData.previous && (
                  <div className="mb-6">
                    <h3 className="text-base font-bold text-white mb-3 flex items-center gap-2">
                      <TrendingUp className="w-4 h-4" style={{ color: theme.primary }} /> vs. Previous Season ({seasonSummaryData.previous.season.name})
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(() => {
                        const curr = seasonSummaryData.current;
                        const prev = seasonSummaryData.previous.data;
                        const comparisons = [
                          { label: 'Win Rate', curr: `${curr.winRate.toFixed(1)}%`, prev: `${prev.winRate.toFixed(1)}%`, diff: curr.winRate - prev.winRate, suffix: '%' },
                          { label: 'Goals/Match', curr: curr.totalMatches > 0 ? (curr.goalsFor / curr.totalMatches).toFixed(2) : '0', prev: prev.totalMatches > 0 ? (prev.goalsFor / prev.totalMatches).toFixed(2) : '0', diff: (curr.totalMatches > 0 ? curr.goalsFor / curr.totalMatches : 0) - (prev.totalMatches > 0 ? prev.goalsFor / prev.totalMatches : 0) },
                          { label: 'Conceded/Match', curr: curr.totalMatches > 0 ? (curr.goalsAgainst / curr.totalMatches).toFixed(2) : '0', prev: prev.totalMatches > 0 ? (prev.goalsAgainst / prev.totalMatches).toFixed(2) : '0', diff: (curr.totalMatches > 0 ? curr.goalsAgainst / curr.totalMatches : 0) - (prev.totalMatches > 0 ? prev.goalsAgainst / prev.totalMatches : 0), invert: true },
                          { label: 'Avg Possession', curr: `${curr.avgPossession.toFixed(1)}%`, prev: `${prev.avgPossession.toFixed(1)}%`, diff: curr.avgPossession - prev.avgPossession },
                          { label: 'Avg xG', curr: curr.avgXg.toFixed(2), prev: prev.avgXg.toFixed(2), diff: curr.avgXg - prev.avgXg },
                          { label: 'Clean Sheets', curr: curr.cleanSheets, prev: prev.cleanSheets, diff: curr.cleanSheets - prev.cleanSheets },
                        ];
                        return comparisons.map(c => (
                          <div key={c.label} className="bg-[#0f0f1a] border border-gray-800/50 rounded-lg p-2.5">
                            <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1">{c.label}</div>
                            <div className="flex items-baseline justify-between">
                              <span className="text-sm font-bold text-white">{c.curr}</span>
                              <span className={cn("text-xs font-bold",
                                (c.invert ? c.diff < 0 : c.diff > 0) ? 'text-emerald-400' :
                                (c.invert ? c.diff > 0 : c.diff < 0) ? 'text-red-400' : 'text-gray-500'
                              )}>
                                {c.diff > 0 ? '+' : ''}{typeof c.diff === 'number' ? c.diff.toFixed(1) : c.diff}
                              </span>
                            </div>
                            <div className="text-[10px] text-gray-600 mt-0.5">prev: {c.prev}</div>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>
                )}

                {!seasonSummaryData.previous && (
                  <div className="mb-6 text-center py-4 text-gray-500 bg-[#0f0f1a] rounded-xl border border-dashed border-gray-700/50">
                    <TrendingUp className="w-8 h-8 mx-auto mb-2 opacity-20" />
                    <p className="text-sm">No previous season found for comparison</p>
                    <p className="text-xs text-gray-600 mt-1">Comparison will be available when there are multiple seasons with the same team</p>
                  </div>
                )}

                {/* Competitions Setup */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <Swords className="w-4 h-4" style={{ color: theme.primary }} /> Season Competitions
                    </h3>
                    <Button variant="ghost" size="sm" className="text-emerald-400 hover:text-emerald-300 text-xs" onClick={() => setShowCompetitionSetup(true)}>
                      <Edit2 className="w-3.5 h-3.5 mr-1" /> Edit
                    </Button>
                  </div>
                  {seasonCompetitions.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {seasonCompetitions.map(c => {
                        const ct = getCompetitionTheme(c.competition);
                        return (
                        <span key={c.id} className={cn("inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border", ct.bg, ct.border, ct.color)}>
                          {c.competition}
                          <button
                            onClick={() => {
                              setNotificationModal({
                                title: 'Remove Competition',
                                message: `Remove "${c.competition}" from this season? (Matches won't be deleted, only the competition tag.)`,
                                type: 'warning',
                                showCancel: true,
                                confirmLabel: 'Remove',
                                onConfirm: async () => {
                                  setNotificationModal(null);
                                  const remaining = seasonCompetitions.filter(sc => sc.id !== c.id).map(sc => sc.competition);
                                  await handleSaveCompetitions(remaining);
                                },
                              });
                            }}
                            className="hover:text-white transition-colors"
                            title={`Remove ${c.competition}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-center py-4 text-gray-500 bg-[#0f0f1a] rounded-xl border border-dashed border-gray-700/50">
                      <p className="text-sm">No competitions defined</p>
                      <p className="text-xs text-gray-600 mt-1">Click "Edit" to set which competitions you're in this season</p>
                    </div>
                  )}
                </div>

                {/* Finish Season Button */}
                {seasonSummaryData?.current && seasonTrophies.length > 0 && (
                  <div className="mt-6 pt-4 border-t border-gray-700/50">
                    <Button
                      className="w-full py-3 text-base font-bold bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-black rounded-xl"
                      onClick={() => {
                        setShowSeasonSummary(false);
                        setShowSeasonFinale(true);
                      }}
                    >
                      <Trophy className="w-5 h-5 mr-2" /> Finish Season
                    </Button>
                  </div>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Season Finale Screen */}
        <AnimatePresence>
          {showSeasonFinale && seasonSummaryData && (() => {
            const data = seasonSummaryData;
            const compLeaders = data.competitionLeaders || {};
            const comps = Object.keys(compLeaders);
            return (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black z-[70] overflow-y-auto"
              >
                <div className="w-full max-w-2xl mx-auto p-4 sm:p-8 min-h-full flex flex-col justify-center py-8">
                  {/* Close Button */}
                  <div className="flex justify-end mb-4">
                    <Button variant="ghost" size="sm" onClick={() => setShowSeasonFinale(false)}>
                      <X className="w-5 h-5" />
                    </Button>
                  </div>

                  {/* Season Title */}
                  <motion.div
                    initial={{ opacity: 0, y: 30 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.2 }}
                    className="text-center mb-8"
                  >
                    <h1 className="text-3xl sm:text-4xl font-extrabold text-white mb-2">{data.season.name}</h1>
                    <p className="text-gray-400 text-sm">Season Summary</p>
                  </motion.div>

                  {/* Season Awards - Animated Cards */}
                  {data.current && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-10">
                      {/* Best Player */}
                      {data.current.topRated && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.5, y: 40 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          transition={{ delay: 0.6, type: 'spring', stiffness: 200 }}
                          className="bg-gradient-to-b from-amber-500/20 to-amber-500/5 border border-amber-500/40 rounded-2xl p-5 text-center relative overflow-hidden"
                        >
                          <motion.div
                            animate={{ rotate: [0, 5, -5, 0] }}
                            transition={{ repeat: Infinity, duration: 4, ease: 'easeInOut' }}
                            className="text-4xl mb-2"
                          >⭐</motion.div>
                          <div className="text-[10px] text-amber-400 uppercase tracking-widest font-bold mb-2">Player of the Season</div>
                          <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: 1.0 }}
                            className="text-xl font-extrabold text-white mb-1"
                          >{data.current.topRated.name}</motion.div>
                          <div className="text-2xl font-black text-amber-400">{data.current.topRated.avgRating}</div>
                          <div className="text-[10px] text-gray-500">Avg Rating</div>
                        </motion.div>
                      )}

                      {/* Top Scorer */}
                      {data.current.topScorer && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.5, y: 40 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          transition={{ delay: 0.9, type: 'spring', stiffness: 200 }}
                          className="bg-gradient-to-b from-emerald-500/20 to-emerald-500/5 border border-emerald-500/40 rounded-2xl p-5 text-center relative overflow-hidden"
                        >
                          <motion.div
                            animate={{ scale: [1, 1.2, 1] }}
                            transition={{ repeat: Infinity, duration: 2, ease: 'easeInOut' }}
                            className="flex items-center justify-center mb-2"
                          ><Target className="w-10 h-10 text-emerald-400" /></motion.div>
                          <div className="text-[10px] text-emerald-400 uppercase tracking-widest font-bold mb-2">Top Scorer</div>
                          <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: 1.3 }}
                            className="text-xl font-extrabold text-white mb-1"
                          >{data.current.topScorer.name}</motion.div>
                          <div className="text-2xl font-black text-emerald-400">{data.current.topScorer.goals}</div>
                          <div className="text-[10px] text-gray-500">Goals</div>
                        </motion.div>
                      )}

                      {/* Top Assister */}
                      {data.current.topAssister && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.5, y: 40 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          transition={{ delay: 1.2, type: 'spring', stiffness: 200 }}
                          className="bg-gradient-to-b from-blue-500/20 to-blue-500/5 border border-blue-500/40 rounded-2xl p-5 text-center relative overflow-hidden"
                        >
                          <motion.div
                            animate={{ x: [0, 5, -5, 0] }}
                            transition={{ repeat: Infinity, duration: 3, ease: 'easeInOut' }}
                            className="flex items-center justify-center mb-2"
                          ><Zap className="w-10 h-10 text-blue-400" /></motion.div>
                          <div className="text-[10px] text-blue-400 uppercase tracking-widest font-bold mb-2">Top Assister</div>
                          <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: 1.6 }}
                            className="text-xl font-extrabold text-white mb-1"
                          >{data.current.topAssister.name}</motion.div>
                          <div className="text-2xl font-black text-blue-400">{data.current.topAssister.assists}</div>
                          <div className="text-[10px] text-gray-500">Assists</div>
                        </motion.div>
                      )}
                    </div>
                  )}

                  {/* Per-Competition Leaders */}
                  {comps.length > 0 && (
                    <motion.div
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 1.8 }}
                    >
                      <h3 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-4 flex items-center gap-2">
                        <Swords className="w-4 h-4" /> Competition Leaders
                      </h3>
                      <div className="space-y-3">
                        {comps.map((comp, ci) => {
                          const cl = compLeaders[comp];
                          const ct = getCompetitionTheme(comp);
                          return (
                            <motion.div
                              key={comp}
                              initial={{ opacity: 0, x: -20 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: 2.0 + ci * 0.15 }}
                              className={cn("rounded-xl border p-4", ct.bg, ct.border)}
                            >
                              <div className="flex items-center justify-between mb-3">
                                <span className={cn("text-sm font-bold", ct.color)}>{comp}</span>
                                <span className="text-[10px] text-gray-500">{cl.matches} matches</span>
                              </div>
                              <div className="grid grid-cols-3 gap-2">
                                <div className="text-center">
                                  <div className="text-[9px] text-amber-400 uppercase tracking-wider font-bold">Best Player</div>
                                  {cl.topRated ? (
                                    <>
                                      <div className="text-xs font-bold text-white truncate mt-0.5">{cl.topRated.name}</div>
                                      <div className="text-[10px] text-amber-400 font-bold">{cl.topRated.avgRating}</div>
                                    </>
                                  ) : (
                                    <div className="text-[10px] text-gray-600 mt-0.5">—</div>
                                  )}
                                </div>
                                <div className="text-center">
                                  <div className="text-[9px] text-emerald-400 uppercase tracking-wider font-bold">Top Scorer</div>
                                  {cl.topScorer ? (
                                    <>
                                      <div className="text-xs font-bold text-white truncate mt-0.5">{cl.topScorer.name}</div>
                                      <div className="text-[10px] text-emerald-400 font-bold">{cl.topScorer.goals} goals</div>
                                    </>
                                  ) : (
                                    <div className="text-[10px] text-gray-600 mt-0.5">—</div>
                                  )}
                                </div>
                                <div className="text-center">
                                  <div className="text-[9px] text-blue-400 uppercase tracking-wider font-bold">Top Assister</div>
                                  {cl.topAssister ? (
                                    <>
                                      <div className="text-xs font-bold text-white truncate mt-0.5">{cl.topAssister.name}</div>
                                      <div className="text-[10px] text-blue-400 font-bold">{cl.topAssister.assists} assists</div>
                                    </>
                                  ) : (
                                    <div className="text-[10px] text-gray-600 mt-0.5">—</div>
                                  )}
                                </div>
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}

                  {/* Close Button */}
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 2.5 }}
                    className="mt-8 text-center"
                  >
                    <Button
                      variant="ghost"
                      className="text-gray-400 hover:text-white border border-gray-700 px-8 py-2"
                      onClick={() => setShowSeasonFinale(false)}
                    >
                      Close
                    </Button>
                  </motion.div>
                </div>
              </motion.div>
            );
          })()}
        </AnimatePresence>

        {/* Trophy Form Modal */}
        <AnimatePresence>
          {showTrophyForm && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 z-[60] flex items-center justify-center p-2 sm:p-4"
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-sm"
              >
                <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-amber-400" /> Add Competition Result
                </h3>
                <div className="space-y-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">Competition</label>
                    <select
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                      value={trophyCompetition}
                      onChange={(e) => { setTrophyCompetition(e.target.value); setTrophyResult(''); }}
                    >
                      <option value="">Select competition...</option>
                      {competitions.filter(c => c !== 'All').map(comp => (
                        <option key={comp} value={comp}>{comp}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">Result</label>
                    <select
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                      value={trophyResult}
                      onChange={(e) => setTrophyResult(e.target.value)}
                    >
                      <option value="">Select result...</option>
                      {['CL Qualifiers', 'EL Qualifiers', 'ECL Qualifiers'].includes(trophyCompetition) ? (
                        <>
                          <option value="qualified">Qualified</option>
                          <option value="not-qualified">Not Qualified</option>
                        </>
                      ) : LEAGUE_COMPETITIONS.has(trophyCompetition) ? (
                        <>
                          {Array.from({ length: 20 }, (_, i) => i + 1).map(pos => (
                            <option key={pos} value={`position-${pos}`}>{pos}{pos === 1 ? 'st' : pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th'} Place</option>
                          ))}
                        </>
                      ) : (
                        <>
                          <option value="winner">Winner</option>
                          <option value="runner-up">Runner Up</option>
                          <option value="semi-final">Semi Final</option>
                          <option value="quarter-final">Quarter Final</option>
                          <option value="round-of-16">Round of 16</option>
                          <option value="playoff">Playoff</option>
                          <option value="league-stage">League Stage</option>
                          <option value="qualifying-round">Qualifying Round</option>
                          <option value="other">Other</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">
                      Details <span className="text-gray-500 font-normal">(optional)</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g., 1st place, 85 points"
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                      value={trophyDetails}
                      onChange={(e) => setTrophyDetails(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <Button variant="ghost" onClick={() => { setShowTrophyForm(false); setTrophyCompetition(''); setTrophyResult(''); setTrophyDetails(''); }}>Cancel</Button>
                    <Button
                      onClick={handleSaveTrophy}
                      disabled={!trophyCompetition || !trophyResult}
                      style={{ backgroundColor: theme.primary }}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Competition Setup Modal */}
        <AnimatePresence>
          {showCompetitionSetup && (() => {
            const editComps = seasonCompetitions.map(c => c.competition);
            return (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/70 z-[60] flex items-center justify-center p-2 sm:p-4"
              >
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-md"
                >
                  <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                    <Swords className="w-5 h-5" style={{ color: theme.primary }} /> Edit Competitions
                  </h3>
                  <CompetitionEditor
                    initial={editComps}
                    onSave={handleSaveCompetitions}
                    onCancel={() => setShowCompetitionSetup(false)}
                    theme={theme}
                    seasons={seasons}
                    currentSeasonId={selectedSeason?.id}
                    teamName={selectedSeason?.team_name}
                    onNotify={(n) => setNotificationModal(n)}
                  />
                </motion.div>
              </motion.div>
            );
          })()}
        </AnimatePresence>

        {/* Undo Toast */}
        <AnimatePresence>
          {undoToast && (
            <motion.div
              initial={{ y: 100, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 100, opacity: 0 }}
              className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] bg-[#1a1a2e] border border-gray-700 rounded-xl shadow-2xl shadow-black/50 px-5 py-3 flex items-center gap-4"
            >
              <span className="text-sm text-gray-300">{undoToast.message}</span>
              <button
                className="text-sm font-bold text-emerald-400 hover:text-emerald-300 transition-colors uppercase tracking-wide"
                onClick={async () => {
                  await undoToast.undoAction();
                  dismissUndoToast();
                }}
              >
                Undo
              </button>
              <button className="text-gray-600 hover:text-white transition-colors" onClick={dismissUndoToast}>
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Edit Trophy Modal */}
        <AnimatePresence>
          {editingTrophy && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 z-[65] flex items-center justify-center p-2 sm:p-4"
              onClick={() => setEditingTrophy(null)}
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-sm"
                onClick={e => e.stopPropagation()}
              >
                <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                  <Edit2 className="w-5 h-5 text-blue-400" /> Edit Trophy Result
                </h3>
                <div className="space-y-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">Competition</label>
                    <div className={cn("text-sm font-bold px-3 py-2", getCompetitionTheme(editingTrophy.competition).color)}>{editingTrophy.competition}</div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">Result</label>
                    <select
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                      value={editTrophyResult}
                      onChange={(e) => setEditTrophyResult(e.target.value)}
                    >
                      <option value="">Select result...</option>
                      {['CL Qualifiers', 'EL Qualifiers', 'ECL Qualifiers'].includes(editingTrophy.competition) ? (
                        <>
                          <option value="qualified">Qualified</option>
                          <option value="not-qualified">Not Qualified</option>
                        </>
                      ) : LEAGUE_COMPETITIONS.has(editingTrophy.competition) ? (
                        <>
                          {Array.from({ length: 20 }, (_, i) => i + 1).map(pos => (
                            <option key={pos} value={`position-${pos}`}>{pos}{pos === 1 ? 'st' : pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th'} Place</option>
                          ))}
                        </>
                      ) : (
                        <>
                          <option value="winner">Winner</option>
                          <option value="runner-up">Runner Up</option>
                          <option value="semi-final">Semi Final</option>
                          <option value="quarter-final">Quarter Final</option>
                          <option value="round-of-16">Round of 16</option>
                          <option value="playoff">Playoff</option>
                          <option value="league-stage">League Stage</option>
                          <option value="qualifying-round">Qualifying Round</option>
                          <option value="other">Other</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">
                      Details <span className="text-gray-500 font-normal">(optional)</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g., 1st place, 85 points"
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                      value={editTrophyDetails}
                      onChange={(e) => setEditTrophyDetails(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <Button variant="ghost" onClick={() => setEditingTrophy(null)}>Cancel</Button>
                    <Button
                      onClick={() => handleUpdateTrophy(editingTrophy.id, editingTrophy.season_id, editTrophyResult, editTrophyDetails)}
                      disabled={!editTrophyResult}
                      style={{ backgroundColor: theme.primary }}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Player Merge Conflict Modal */}
        <AnimatePresence>
          {mergeConflict && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 z-[70] flex items-center justify-center p-2 sm:p-4"
              onClick={() => setMergeConflict(null)}
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-md"
                onClick={e => e.stopPropagation()}
              >
                <h3 className="text-lg font-bold text-white mb-1 flex items-center gap-2">
                  <Users className="w-5 h-5 text-amber-400" /> Player Already Exists
                </h3>
                <p className="text-sm text-gray-400 mb-4">
                  A player named <span className="text-white font-semibold">"{mergeConflict.newName}"</span> already exists. Which player do you want to keep?
                </p>
                <div className="grid grid-cols-2 gap-3 mb-4">
                  {/* Current player (being renamed) */}
                  <button
                    className="text-left p-3 rounded-lg border border-gray-700/50 bg-gray-800/30 hover:border-emerald-500/50 hover:bg-emerald-500/10 transition-colors group"
                    onClick={() => { handleUpdatePlayerName('current'); }}
                  >
                    <p className="text-xs text-gray-500 mb-1">Rename & merge into:</p>
                    <p className="text-sm font-bold text-white group-hover:text-emerald-400 transition-colors">{mergeConflict.currentPlayer.name}</p>
                    {mergeConflict.currentPlayer.position && <p className="text-xs text-gray-500">{mergeConflict.currentPlayer.position}</p>}
                    <div className="mt-2 space-y-0.5 text-xs text-gray-400">
                      <p>{mergeConflict.currentPlayer.stats.matches} matches</p>
                      <p>{mergeConflict.currentPlayer.stats.goals} goals, {mergeConflict.currentPlayer.stats.assists} assists</p>
                      {mergeConflict.currentPlayer.stats.avg_rating && <p>Avg rating: {mergeConflict.currentPlayer.stats.avg_rating}</p>}
                    </div>
                    <p className="mt-2 text-[10px] text-emerald-500/70">Will be renamed to "{mergeConflict.newName}", existing player's stats merged in</p>
                  </button>
                  {/* Existing player with the target name */}
                  <button
                    className="text-left p-3 rounded-lg border border-gray-700/50 bg-gray-800/30 hover:border-blue-500/50 hover:bg-blue-500/10 transition-colors group"
                    onClick={() => { handleUpdatePlayerName('existing'); }}
                  >
                    <p className="text-xs text-gray-500 mb-1">Merge into existing:</p>
                    <p className="text-sm font-bold text-white group-hover:text-blue-400 transition-colors">{mergeConflict.existingPlayer.name}</p>
                    {mergeConflict.existingPlayer.position && <p className="text-xs text-gray-500">{mergeConflict.existingPlayer.position}</p>}
                    <div className="mt-2 space-y-0.5 text-xs text-gray-400">
                      <p>{mergeConflict.existingPlayer.stats.matches} matches</p>
                      <p>{mergeConflict.existingPlayer.stats.goals} goals, {mergeConflict.existingPlayer.stats.assists} assists</p>
                      {mergeConflict.existingPlayer.stats.avg_rating && <p>Avg rating: {mergeConflict.existingPlayer.stats.avg_rating}</p>}
                    </div>
                    <p className="mt-2 text-[10px] text-blue-500/70">Current player's stats merged into this player</p>
                  </button>
                </div>
                <div className="flex justify-end">
                  <Button variant="ghost" onClick={() => setMergeConflict(null)}>Cancel</Button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Standalone Trophy Form Modal (for main page) */}
        <AnimatePresence>
          {showStandaloneTrophyForm && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 z-[60] flex items-center justify-center p-2 sm:p-4"
              onClick={() => setShowStandaloneTrophyForm(false)}
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-sm"
                onClick={e => e.stopPropagation()}
              >
                <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-amber-400" /> Add Trophy / Result
                </h3>
                <div className="space-y-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">Season</label>
                    <select
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                      value={standaloneTrophySeasonId || 'custom'}
                      onChange={(e) => {
                        if (e.target.value === 'custom') {
                          setStandaloneTrophySeasonId(null);
                        } else {
                          setStandaloneTrophySeasonId(Number(e.target.value));
                          setStandaloneTrophyLabel('');
                        }
                      }}
                    >
                      <option value="custom">Custom label (no season)...</option>
                      {seasons.map(s => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                    {!standaloneTrophySeasonId && (
                      <input
                        type="text"
                        placeholder="e.g., 2024/25, Pre-Season, Youth League"
                        className="w-full mt-2 border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                        value={standaloneTrophyLabel}
                        onChange={(e) => setStandaloneTrophyLabel(e.target.value)}
                      />
                    )}
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">Competition</label>
                    <select
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                      value={standaloneTrophyCompetition}
                      onChange={(e) => { setStandaloneTrophyCompetition(e.target.value); setStandaloneTrophyResult(''); }}
                    >
                      <option value="">Select competition...</option>
                      {KNOWN_COMPETITIONS.map(comp => (
                        <option key={comp} value={comp}>{comp}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">Result</label>
                    <select
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                      value={standaloneTrophyResult}
                      onChange={(e) => setStandaloneTrophyResult(e.target.value)}
                    >
                      <option value="">Select result...</option>
                      {['CL Qualifiers', 'EL Qualifiers', 'ECL Qualifiers'].includes(standaloneTrophyCompetition) ? (
                        <>
                          <option value="qualified">Qualified</option>
                          <option value="not-qualified">Not Qualified</option>
                        </>
                      ) : LEAGUE_COMPETITIONS.has(standaloneTrophyCompetition) ? (
                        <>
                          {Array.from({ length: 20 }, (_, i) => i + 1).map(pos => (
                            <option key={pos} value={`position-${pos}`}>{pos}{pos === 1 ? 'st' : pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th'} Place</option>
                          ))}
                        </>
                      ) : (
                        <>
                          <option value="winner">Winner</option>
                          <option value="runner-up">Runner Up</option>
                          <option value="semi-final">Semi Final</option>
                          <option value="quarter-final">Quarter Final</option>
                          <option value="round-of-16">Round of 16</option>
                          <option value="playoff">Playoff</option>
                          <option value="league-stage">League Stage</option>
                          <option value="qualifying-round">Qualifying Round</option>
                          <option value="other">Other</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-400 mb-1">
                      Details <span className="text-gray-500 font-normal">(optional)</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g., 1st place, 85 points"
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                      value={standaloneTrophyDetails}
                      onChange={(e) => setStandaloneTrophyDetails(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <Button variant="ghost" onClick={() => { setShowStandaloneTrophyForm(false); setStandaloneTrophySeasonId(null); setStandaloneTrophyLabel(''); setStandaloneTrophyCompetition(''); setStandaloneTrophyResult(''); setStandaloneTrophyDetails(''); }}>Cancel</Button>
                    <Button
                      onClick={handleAddStandaloneTrophy}
                      disabled={(!standaloneTrophySeasonId && !standaloneTrophyLabel.trim()) || !standaloneTrophyCompetition || !standaloneTrophyResult}
                      style={{ backgroundColor: theme.primary }}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* In-App Notification Modal */}
        <AnimatePresence>
          {notificationModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 z-[70] flex items-center justify-center p-2 sm:p-4"
              onClick={() => setNotificationModal(null)}
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 20 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-md max-h-[80vh] overflow-y-auto"
                onClick={e => e.stopPropagation()}
              >
                <div className="flex items-start gap-3 mb-4">
                  <div className={cn("p-2 rounded-lg flex-shrink-0", {
                    'bg-emerald-500/15': notificationModal.type === 'success',
                    'bg-amber-500/15': notificationModal.type === 'warning',
                    'bg-rose-500/15': notificationModal.type === 'error',
                    'bg-blue-500/15': notificationModal.type === 'info',
                  })}>
                    {notificationModal.type === 'success' && <Check className="w-5 h-5 text-emerald-400" />}
                    {notificationModal.type === 'warning' && <Flame className="w-5 h-5 text-amber-400" />}
                    {notificationModal.type === 'error' && <X className="w-5 h-5 text-rose-400" />}
                    {notificationModal.type === 'info' && <Activity className="w-5 h-5 text-blue-400" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className={cn("text-lg font-bold", {
                      'text-emerald-400': notificationModal.type === 'success',
                      'text-amber-400': notificationModal.type === 'warning',
                      'text-rose-400': notificationModal.type === 'error',
                      'text-blue-400': notificationModal.type === 'info',
                    })}>{notificationModal.title}</h3>
                  </div>
                  <Button variant="ghost" size="sm" className="text-gray-500 hover:text-white flex-shrink-0 -mt-1" onClick={() => setNotificationModal(null)}>
                    <X className="w-4 h-4" />
                  </Button>
                </div>
                <div className="text-sm text-gray-300 whitespace-pre-line leading-relaxed">
                  {notificationModal.message}
                </div>
                <div className="flex justify-end gap-2 mt-5">
                  {notificationModal.showCancel && (
                    <Button variant="ghost" onClick={() => setNotificationModal(null)}>Close</Button>
                  )}
                  {notificationModal.secondaryAction && (
                    <Button variant="outline" onClick={notificationModal.secondaryAction.onClick}>
                      {notificationModal.secondaryAction.label}
                    </Button>
                  )}
                  {notificationModal.onConfirm ? (
                    <Button onClick={notificationModal.onConfirm} style={{ backgroundColor: theme.primary }} className="text-white">
                      {notificationModal.confirmLabel || 'OK'}
                    </Button>
                  ) : (
                    <Button onClick={() => setNotificationModal(null)} style={{ backgroundColor: theme.primary }} className="text-white">
                      OK
                    </Button>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}

          {/* Player Name Resolution Modal */}
          {playerResolveModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 z-[80] flex items-center justify-center p-2 sm:p-4"
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 20 }}
                className="bg-[#1a1a2e] border border-blue-500/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-md max-h-[80vh] overflow-y-auto"
                onClick={e => e.stopPropagation()}
              >
                {(() => {
                  const current = playerResolveModal.queue[playerResolveModal.currentIndex];
                  if (!current) return null;
                  return (
                    <>
                      <div className="flex items-start gap-3 mb-4">
                        <div className="p-2 rounded-lg flex-shrink-0 bg-blue-500/15">
                          <Users className="w-5 h-5 text-blue-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="text-lg font-bold text-blue-400">Player Found</h3>
                          <p className="text-[10px] text-gray-500">{playerResolveModal.currentIndex + 1} of {playerResolveModal.queue.length}</p>
                        </div>
                      </div>
                      <p className="text-sm text-gray-300 mb-4">
                        Player <span className="font-bold text-white">"{current.name}"</span> matches multiple players. Who is this?
                      </p>
                      <div className="space-y-2 mb-5">
                        {current.options.map((opt) => (
                          <label key={opt} className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-gray-700 bg-[#0f0f1a] hover:bg-gray-800/50 cursor-pointer transition-colors">
                            <input
                              type="radio"
                              name="player-resolve"
                              value={opt}
                              checked={playerResolveModal.selectedOption === opt}
                              onChange={() => setPlayerResolveModal({ ...playerResolveModal, selectedOption: opt })}
                              className="accent-blue-500"
                            />
                            <span className="text-sm text-white">{opt}</span>
                          </label>
                        ))}
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button
                          onClick={() => {
                            const newResolutions = { ...playerResolveModal.resolutions, [current.name]: playerResolveModal.selectedOption };
                            const nextIndex = playerResolveModal.currentIndex + 1;
                            if (nextIndex >= playerResolveModal.queue.length) {
                              playerResolveModal.onComplete(newResolutions);
                            } else {
                              setPlayerResolveModal({
                                ...playerResolveModal,
                                currentIndex: nextIndex,
                                resolutions: newResolutions,
                                selectedOption: playerResolveModal.queue[nextIndex].options[0] || '',
                              });
                            }
                          }}
                          style={{ backgroundColor: theme.primary }}
                          className="text-white"
                        >
                          {playerResolveModal.currentIndex + 1 < playerResolveModal.queue.length ? 'Next' : 'Done'}
                        </Button>
                      </div>
                    </>
                  );
                })()}
              </motion.div>
            </motion.div>
          )}

          {/* Generic Confirm/Input Modal */}
          {confirmModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 z-[80] flex items-center justify-center p-2 sm:p-4"
              onClick={() => setConfirmModal(null)}
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 20 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-md"
                onClick={e => e.stopPropagation()}
              >
                <h3 className="text-lg font-bold text-white mb-3">{confirmModal.title}</h3>
                <p className="text-sm text-gray-300 mb-4 whitespace-pre-line">{confirmModal.message}</p>
                {confirmModal.inputPlaceholder !== undefined && (
                  <input
                    type="text"
                    autoFocus
                    placeholder={confirmModal.inputPlaceholder}
                    value={confirmModal.inputValue || ''}
                    onChange={e => setConfirmModal({ ...confirmModal, inputValue: e.target.value })}
                    onKeyDown={e => { if (e.key === 'Enter') confirmModal.onConfirm(confirmModal.inputValue); }}
                    className="w-full bg-[#0f0f1a] border border-gray-700 text-white rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 mb-4"
                  />
                )}
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setConfirmModal(null)}>{confirmModal.cancelLabel || 'Cancel'}</Button>
                  <Button
                    onClick={() => confirmModal.onConfirm(confirmModal.inputValue)}
                    style={{ backgroundColor: confirmModal.danger ? '#e11d48' : theme.primary }}
                    className="text-white"
                  >
                    {confirmModal.confirmLabel || 'OK'}
                  </Button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Season Settings Modal (Team Name, Color) */}
        <AnimatePresence>
          {showSeasonSettings && selectedSeason && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 z-[60] flex items-center justify-center p-2 sm:p-4"
              onClick={() => setShowSeasonSettings(false)}
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-md"
                onClick={e => e.stopPropagation()}
              >
                <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                  <Settings className="w-5 h-5" style={{ color: theme.primary }} /> Season Settings
                </h3>
                <div className="space-y-4">
                  {/* Season Name */}
                  <div>
                    <label className="block text-xs font-medium text-gray-400 mb-1.5">Season Name</label>
                    <input
                      type="text"
                      value={editSeasonName}
                      onChange={(e) => setEditSeasonName(e.target.value)}
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                      placeholder="e.g., 22/23 Season"
                    />
                  </div>
                  {/* Team Name */}
                  <div>
                    <label className="block text-xs font-medium text-gray-400 mb-1.5">Team Name</label>
                    <input
                      type="text"
                      value={editTeamName}
                      onChange={(e) => setEditTeamName(e.target.value)}
                      className="w-full border border-gray-600 bg-[#0f0f1a] text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 placeholder-gray-500"
                      placeholder="Enter team name..."
                    />
                    {(() => {
                      const filtered = editTeamName.trim()
                        ? ALL_TEAM_NAMES.filter(t => {
                            const q = editTeamName.toLowerCase();
                            return t.toLowerCase().includes(q) || (TEAM_ENGLISH_NAMES[t] || '').toLowerCase().includes(q) || (TEAM_THEMES[t]?.name_he || '').toLowerCase().includes(q);
                          })
                        : [];
                      return filtered.length > 0 && (
                        <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-gray-700 bg-[#0f0f1a] shadow-xl">
                          {filtered.map(t => (
                            <button
                              key={t}
                              type="button"
                              className={cn("w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors hover:bg-gray-700/50",
                                editTeamName === t ? "bg-emerald-500/20 text-emerald-400" : "text-gray-300"
                              )}
                              onClick={() => {
                                setEditTeamName(t);
                                if (TEAM_THEMES[t]) setEditTeamColor(TEAM_THEMES[t].primary);
                              }}
                            >
                              <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: TEAM_THEMES[t]?.primary }} />
                              {TEAM_ENGLISH_NAMES[t] || t}
                              {TEAM_ENGLISH_NAMES[t] && <span className="text-gray-500 text-xs mr-auto">{t}</span>}
                            </button>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                  {/* Team Color */}
                  <div>
                    <label className="block text-xs font-medium text-gray-400 mb-1.5 flex items-center gap-1.5">
                      <Palette className="w-3.5 h-3.5" /> Team Color
                    </label>
                    <div className="flex items-center gap-3">
                      <input
                        type="color"
                        value={editTeamColor}
                        onChange={(e) => setEditTeamColor(e.target.value)}
                        className="w-10 h-10 rounded-lg border border-gray-600 bg-transparent cursor-pointer"
                      />
                      <div className="h-10 flex-1 rounded-lg border border-gray-700" style={{ backgroundColor: editTeamColor + '30' }}>
                        <div className="h-full w-full flex items-center justify-center text-sm font-medium" style={{ color: editTeamColor }}>
                          Preview
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <Button variant="ghost" onClick={() => setShowSeasonSettings(false)}>Cancel</Button>
                    <Button onClick={() => handleUpdateSeason(editSeasonName, editTeamName, editTeamColor)} style={{ backgroundColor: editTeamColor || theme.primary }} className="text-white">
                      <Check className="w-4 h-4 mr-1" /> Save
                    </Button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Manager Profile Modal */}
        <AnimatePresence>
          {selectedManager && managerData && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4"
              onClick={() => { setSelectedManager(null); setManagerData(null); }}
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto"
                onClick={e => e.stopPropagation()}
              >
                {/* Header */}
                <div className="flex justify-between items-start mb-6">
                  <div className="flex items-center gap-3">
                    <div className="w-14 h-14 rounded-full flex items-center justify-center text-xl font-bold text-white" style={{ backgroundColor: theme.primary + '40' }}>
                      {managerData.manager.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <h2 className="text-2xl font-bold text-white">{managerData.manager}</h2>
                      {managerData.teams && managerData.teams.length > 0 && (
                        <p className="text-sm text-gray-400">{managerData.teams.join(', ')}</p>
                      )}
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => { setSelectedManager(null); setManagerData(null); }}>
                    <X className="w-5 h-5" />
                  </Button>
                </div>

                {managerData.stats && (
                  <>
                    {/* Record */}
                    <div className="grid grid-cols-3 gap-3 mb-6">
                      <div className="bg-emerald-500/10 rounded-xl p-3 text-center border border-emerald-500/20">
                        <p className="text-xs text-emerald-400 uppercase tracking-wider mb-1">Wins</p>
                        <p className="text-3xl font-bold text-emerald-400">{managerData.stats.wins}</p>
                      </div>
                      <div className="bg-gray-500/10 rounded-xl p-3 text-center border border-gray-600/30">
                        <p className="text-xs text-gray-400 uppercase tracking-wider mb-1">Draws</p>
                        <p className="text-3xl font-bold text-gray-300">{managerData.stats.draws}</p>
                      </div>
                      <div className="bg-rose-500/10 rounded-xl p-3 text-center border border-rose-500/20">
                        <p className="text-xs text-rose-400 uppercase tracking-wider mb-1">Losses</p>
                        <p className="text-3xl font-bold text-rose-400">{managerData.stats.losses}</p>
                      </div>
                    </div>

                    {/* Goals + Win Rate */}
                    <div className="grid grid-cols-3 gap-3 mb-6">
                      <div className="bg-[#0f0f1a] rounded-xl p-3 text-center border border-gray-800/50">
                        <p className="text-xs text-gray-500 uppercase tracking-wider mb-1">Win Rate</p>
                        <p className="text-xl font-bold text-white">{managerData.stats.totalMatches > 0 ? ((managerData.stats.wins / managerData.stats.totalMatches) * 100).toFixed(0) : 0}%</p>
                      </div>
                      <div className="bg-[#0f0f1a] rounded-xl p-3 text-center border border-gray-800/50">
                        <p className="text-xs text-gray-500 uppercase tracking-wider mb-1">Goals For</p>
                        <p className="text-xl font-bold text-emerald-400">{managerData.stats.goalsFor}</p>
                      </div>
                      <div className="bg-[#0f0f1a] rounded-xl p-3 text-center border border-gray-800/50">
                        <p className="text-xs text-gray-500 uppercase tracking-wider mb-1">Goals Against</p>
                        <p className="text-xl font-bold text-rose-400">{managerData.stats.goalsAgainst}</p>
                      </div>
                    </div>

                    {/* Formations */}
                    {managerData.formations && managerData.formations.length > 0 && (
                      <div className="mb-6">
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Common Formations</p>
                        <div className="flex flex-wrap gap-2">
                          {managerData.formations.map((f: any) => (
                            <span key={f.formation} className="px-3 py-1.5 rounded-lg text-sm font-medium bg-purple-500/10 border border-purple-500/30 text-purple-300">
                              {f.formation} <span className="text-purple-500 text-xs">×{f.count}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Best & Worst Match */}
                    {managerData.matches.length > 0 && (() => {
                      const mgrMatches = managerData.matches;
                      let best = mgrMatches[0], worst = mgrMatches[0];
                      let bestScore = -Infinity, worstScore = Infinity;
                      for (const m of mgrMatches) {
                        const diff = m.goals_for - m.goals_against;
                        const score = diff * 3 + m.goals_for + (m.possession || 0) / 100 + (m.xg || 0) / 10;
                        if (score > bestScore) { best = m; bestScore = score; }
                        if (score < worstScore) { worst = m; worstScore = score; }
                      }
                      return (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
                          <div className="bg-emerald-500/5 rounded-lg border border-emerald-500/20 p-4">
                            <div className="flex items-center gap-2 mb-2">
                              <Trophy className="w-4 h-4 text-emerald-400" />
                              <p className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">Best Match</p>
                            </div>
                            <div className="text-center space-y-1">
                              <p className="text-lg font-bold text-white">{best.goals_for}–{best.goals_against}</p>
                              <p className="text-sm text-gray-300">vs {best.opponent}</p>
                              <p className={cn("text-xs", getCompetitionTheme(best.competition).color)}>{best.competition}</p>
                              {best.match_date && <p className="text-xs text-gray-600">{new Date(best.match_date + 'T00:00:00').toLocaleDateString('en-GB')}</p>}
                            </div>
                          </div>
                          {mgrMatches.length > 1 && (
                            <div className="bg-rose-500/5 rounded-lg border border-rose-500/20 p-4">
                              <div className="flex items-center gap-2 mb-2">
                                <TrendingUp className="w-4 h-4 text-rose-400 rotate-180" />
                                <p className="text-xs font-semibold text-rose-400 uppercase tracking-wider">Worst Match</p>
                              </div>
                              <div className="text-center space-y-1">
                                <p className="text-lg font-bold text-white">{worst.goals_for}–{worst.goals_against}</p>
                                <p className="text-sm text-gray-300">vs {worst.opponent}</p>
                                <p className={cn("text-xs", getCompetitionTheme(worst.competition).color)}>{worst.competition}</p>
                                {worst.match_date && <p className="text-xs text-gray-600">{new Date(worst.match_date + 'T00:00:00').toLocaleDateString('en-GB')}</p>}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* All Matches */}
                    <div>
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">All Matches ({managerData.matches.length})</p>
                      <div className="bg-gray-800/20 rounded-lg border border-gray-700/30 divide-y divide-gray-800/80 max-h-[300px] overflow-y-auto">
                        {managerData.matches.map((m: any) => {
                          const result = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                          const resultColor = result === 'W' ? 'text-emerald-400 bg-emerald-500/15 border-emerald-500/20' : result === 'L' ? 'text-rose-400 bg-rose-500/15 border-rose-500/20' : 'text-gray-400 bg-gray-700/50 border-gray-600/30';
                          return (
                            <div key={m.id} className="px-3 py-2 flex items-center gap-2 hover:bg-gray-800/40 cursor-pointer transition-colors" onClick={() => { if (matches.find(mt => mt.id === m.id)) { setSelectedManager(null); setViewingMatchId(m.id); } }}>
                              <span className={`text-xs font-bold px-1.5 py-0.5 rounded border flex-shrink-0 ${resultColor}`}>{result}</span>
                              <span className="text-xs text-gray-500 w-16 flex-shrink-0">{m.match_date ? new Date(m.match_date + 'T00:00:00').toLocaleDateString('en-GB') : '—'}</span>
                              <span className="font-bold text-sm flex-shrink-0" style={{ color: theme.primary }}>{m.goals_for}–{m.goals_against}</span>
                              <span className="text-sm text-gray-300 truncate">{m.opponent}</span>
                              <span className={cn("text-xs font-medium px-1.5 py-0.5 rounded border flex-shrink-0 hidden sm:block", getCompetitionTheme(m.competition).bg, getCompetitionTheme(m.competition).border, getCompetitionTheme(m.competition).color)}>{m.competition}</span>
                              {m.opponent_formation && <span className="text-xs text-purple-400 flex-shrink-0 ml-auto">{m.opponent_formation}</span>}
                              {m.season_name && <span className="text-[10px] text-gray-600 flex-shrink-0 hidden sm:block">({m.season_name})</span>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                {!managerData.stats && (
                  <div className="text-center py-8 text-gray-500">
                    <UserCircle className="w-12 h-12 mx-auto mb-3 opacity-20" />
                    <p className="text-sm">No match data found for this manager</p>
                  </div>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Player Card Modal */}
        <AnimatePresence>
          {selectedPlayerCard && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4"
              onClick={() => setSelectedPlayerCard(null)}
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#1a1a2e] border border-gray-700/50 rounded-xl shadow-2xl shadow-black/50 p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto"
                onClick={e => e.stopPropagation()}
              >
                {/* Header */}
                <div className="flex justify-between items-start mb-6">
                  <div className="flex-1 min-w-0">
                    {isEditingPlayerName ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <input
                          type="text"
                          className="text-2xl font-bold border-b-2 border-emerald-500 outline-none bg-transparent text-white min-w-0 flex-1"
                          value={editingPlayerName}
                          onChange={e => setEditingPlayerName(e.target.value)}
                          autoFocus
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleUpdatePlayerName();
                            if (e.key === 'Escape') {
                              setIsEditingPlayerName(false);
                              setEditingPlayerName(selectedPlayerCard.name);
                            }
                          }}
                        />
                        <Button type="button" size="sm" onClick={() => handleUpdatePlayerName()} className="bg-emerald-600 hover:bg-emerald-700">Save</Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => {
                          setIsEditingPlayerName(false);
                          setEditingPlayerName(selectedPlayerCard.name);
                        }}>Cancel</Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <h2 className="text-2xl font-bold text-white truncate">{selectedPlayerCard.name}</h2>
                        <button
                          onClick={() => { setIsEditingPlayerName(true); setEditingPlayerName(selectedPlayerCard.name); }}
                          className="text-gray-500 hover:text-emerald-400 transition-colors flex-shrink-0"
                          title="Edit name"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                    <div className="mt-3 flex items-center gap-2">
                      <label className="text-sm text-gray-500">Position:</label>
                      <select
                        className="text-sm border border-gray-600 bg-[#0f0f1a] text-white rounded-md px-2 py-1 focus:ring-2 focus:ring-emerald-500 outline-none"
                        value={selectedPlayerCard.position || ''}
                        onChange={e => handleUpdatePlayerPosition(e.target.value)}
                      >
                        <option value="">Not set</option>
                        <option value="Goalkeeper">Goalkeeper</option>
                        <option value="Defender">Defender</option>
                        <option value="Midfielder">Midfielder</option>
                        <option value="Attacker">Attacker</option>
                      </select>
                    </div>
                    <button
                      className="mt-2 text-xs px-3 py-1.5 rounded-lg border border-gray-700 text-gray-400 hover:text-white hover:border-gray-500 transition-colors flex items-center gap-1.5"
                      onClick={() => { fetchPlayerComparison(selectedPlayerCard.name); }}
                    >
                      <TrendingUp className="w-3.5 h-3.5" /> Compare Across Seasons
                    </button>
                    <button
                      className="mt-2 text-xs px-3 py-1.5 rounded-lg border border-blue-700/50 text-blue-400/70 hover:text-blue-400 hover:border-blue-500 hover:bg-blue-500/10 transition-colors flex items-center gap-1.5"
                      onClick={() => { setHofSplitMode(!hofSplitMode); setHofSplitSelected(new Set()); setHofSplitNewName(''); }}
                    >
                      <GitBranch className="w-3.5 h-3.5" /> {hofSplitMode ? 'Cancel Split' : 'Split Player'}
                    </button>
                    {selectedSeason && (
                      <div className="mt-2 flex gap-2">
                        <button
                          className="text-xs px-3 py-1.5 rounded-lg border border-rose-700/50 text-rose-400/70 hover:text-rose-400 hover:border-rose-500 hover:bg-rose-500/10 transition-colors flex items-center gap-1.5 disabled:opacity-30 disabled:cursor-not-allowed"
                          disabled={selectedPlayerTotalGoals === 0}
                          onClick={() => {
                            setNotificationModal({
                              title: 'Reset Goals',
                              message: `Reset all goals for ${selectedPlayerCard.name} in this season (${selectedSeason.name})? This cannot be undone.`,
                              showCancel: true,
                              confirmLabel: 'Reset',
                              onConfirm: async () => {
                                try {
                                  await fetch(`/api/seasons/${selectedSeason.id}/players/${selectedPlayerCard.id}/reset`, {
                                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ resetGoals: true, resetAssists: false })
                                  });
                                  setSelectedPlayerCard(null);
                                  setViewingMatchId(null);
                                  await fetchSeasonStats(selectedSeason.id, selectedCompetition);
                                  setNotificationModal({ title: 'Done', message: `Goals reset for ${selectedPlayerCard.name}.`, type: 'success' });
                                } catch (e) { console.error('Failed to reset goals:', e); setNotificationModal(null); }
                              }
                            });
                          }}
                        >
                          <RotateCcw className="w-3 h-3" /> Reset Goals
                        </button>
                        <button
                          className="text-xs px-3 py-1.5 rounded-lg border border-rose-700/50 text-rose-400/70 hover:text-rose-400 hover:border-rose-500 hover:bg-rose-500/10 transition-colors flex items-center gap-1.5 disabled:opacity-30 disabled:cursor-not-allowed"
                          disabled={selectedPlayerTotalAssists === 0}
                          onClick={() => {
                            setNotificationModal({
                              title: 'Reset Assists',
                              message: `Reset all assists for ${selectedPlayerCard.name} in this season (${selectedSeason.name})? This cannot be undone.`,
                              showCancel: true,
                              confirmLabel: 'Reset',
                              onConfirm: async () => {
                                try {
                                  await fetch(`/api/seasons/${selectedSeason.id}/players/${selectedPlayerCard.id}/reset`, {
                                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ resetGoals: false, resetAssists: true })
                                  });
                                  setSelectedPlayerCard(null);
                                  setViewingMatchId(null);
                                  await fetchSeasonStats(selectedSeason.id, selectedCompetition);
                                  setNotificationModal({ title: 'Done', message: `Assists reset for ${selectedPlayerCard.name}.`, type: 'success' });
                                } catch (e) { console.error('Failed to reset assists:', e); setNotificationModal(null); }
                              }
                            });
                          }}
                        >
                          <RotateCcw className="w-3 h-3" /> Reset Assists
                        </button>
                      </div>
                    )}
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setSelectedPlayerCard(null)} className="flex-shrink-0">
                    <X className="w-5 h-5" />
                  </Button>
                </div>

                {/* Season Stats Grid (all competitions) */}
                <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-3">
                  <div className="bg-emerald-500/10 rounded-xl p-2.5 sm:p-3 text-center border border-emerald-500/20">
                    <Target className="w-4 h-4 text-emerald-400 mx-auto mb-1" />
                    <p className="text-[10px] sm:text-xs font-semibold text-emerald-400 uppercase tracking-wider mb-1">Goals</p>
                    <p className="text-2xl sm:text-3xl font-bold text-emerald-400">{selectedPlayerTotalGoals}</p>
                    <p className="text-xs text-emerald-500/70 mt-1">
                      {selectedPlayerHistory.length > 0 ? (selectedPlayerTotalGoals / selectedPlayerHistory.length).toFixed(2) : '0.00'}/match
                    </p>
                  </div>
                  <div className="bg-blue-500/10 rounded-xl p-2.5 sm:p-3 text-center border border-blue-500/20">
                    <TrendingUp className="w-4 h-4 text-blue-400 mx-auto mb-1" />
                    <p className="text-[10px] sm:text-xs font-semibold text-blue-400 uppercase tracking-wider mb-1">Assists</p>
                    <p className="text-2xl sm:text-3xl font-bold text-blue-400">{selectedPlayerTotalAssists}</p>
                    <p className="text-xs text-blue-500/70 mt-1">
                      {selectedPlayerHistory.length > 0 ? (selectedPlayerTotalAssists / selectedPlayerHistory.length).toFixed(2) : '0.00'}/match
                    </p>
                  </div>
                  <div className="bg-gray-800/50 rounded-xl p-2.5 sm:p-3 text-center border border-gray-700/30">
                    <Swords className="w-4 h-4 text-gray-400 mx-auto mb-1" />
                    <p className="text-[10px] sm:text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Apps</p>
                    <p className="text-2xl sm:text-3xl font-bold text-white">{selectedPlayerHistory.length}</p>
                    <p className="text-xs text-gray-500 mt-1">matches</p>
                  </div>
                </div>
                {/* Cards row */}
                <div className="grid grid-cols-2 gap-2 sm:gap-3 mb-4 sm:mb-6">
                  <div className="bg-yellow-500/10 rounded-xl p-2 sm:p-3 border border-yellow-500/20">
                    <div className="flex items-center justify-center gap-2">
                      <div className="w-4 h-5 sm:w-5 sm:h-6 rounded-sm bg-yellow-400 flex-shrink-0" />
                      <span className="text-lg sm:text-xl font-bold text-yellow-400">{selectedPlayerTotalYellows}</span>
                      <span className="text-[10px] sm:text-xs text-yellow-500/70 uppercase font-semibold">Yellow</span>
                      <button
                        type="button"
                        className="w-5 h-5 rounded-full bg-yellow-400/20 border border-yellow-400/40 text-yellow-400 flex items-center justify-center hover:bg-yellow-400/30 transition-colors ml-1"
                        onClick={() => setAddingCardType(addingCardType === 'yellow' ? null : 'yellow')}
                        title="Add yellow card"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <div className="bg-rose-500/10 rounded-xl p-2 sm:p-3 border border-rose-500/20">
                    <div className="flex items-center justify-center gap-2">
                      <div className="w-4 h-5 sm:w-5 sm:h-6 rounded-sm bg-rose-500 flex-shrink-0" />
                      <span className="text-lg sm:text-xl font-bold text-rose-400">{selectedPlayerTotalReds}</span>
                      <span className="text-[10px] sm:text-xs text-rose-500/70 uppercase font-semibold">Red</span>
                      <button
                        type="button"
                        className="w-5 h-5 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-400 flex items-center justify-center hover:bg-rose-500/30 transition-colors ml-1"
                        onClick={() => setAddingCardType(addingCardType === 'red' ? null : 'red')}
                        title="Add red card"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
                {/* Card match picker */}
                {addingCardType && selectedPlayerCard && (
                  <div className="mb-4 sm:mb-6 rounded-xl border border-gray-700/50 bg-[#0f0f1a] overflow-hidden">
                    <div className="px-3 py-2 border-b border-gray-700/30 flex items-center justify-between">
                      <span className="text-xs font-semibold text-gray-300 flex items-center gap-2">
                        <div className={`w-3 h-4 rounded-sm ${addingCardType === 'yellow' ? 'bg-yellow-400' : 'bg-rose-500'}`} />
                        Select match to add {addingCardType} card
                      </span>
                      <button onClick={() => setAddingCardType(null)} className="text-gray-500 hover:text-white transition-colors">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-gray-700/30">
                      {selectedPlayerHistory.map(match => {
                        const hasCard = addingCardType === 'yellow' ? match.yellow_cards > 0 : match.red_cards > 0;
                        return (
                          <button
                            key={match.match_id}
                            type="button"
                            className={`w-full flex items-center justify-between px-3 py-2 text-left transition-colors ${hasCard ? 'bg-gray-800/60' : 'hover:bg-gray-800/40'}`}
                            onClick={() => {
                              handleToggleCardForMatch(
                                match.match_id,
                                selectedPlayerCard.id,
                                addingCardType,
                                addingCardType === 'yellow' ? match.yellow_cards : match.red_cards
                              );
                            }}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs text-gray-500 w-16 flex-shrink-0">
                                {match.match_date ? new Date(match.match_date + 'T00:00:00').toLocaleDateString('en-GB') : '—'}
                              </span>
                              <span className="text-sm text-gray-200 truncate">{match.opponent}</span>
                              <span className="text-xs text-gray-500 flex-shrink-0">{match.goals_for}-{match.goals_against}</span>
                            </div>
                            {hasCard && (
                              <div className={`w-3.5 h-5 rounded-sm flex-shrink-0 ${addingCardType === 'yellow' ? 'bg-yellow-400' : 'bg-rose-500'}`} />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Suspension Tracker per Competition */}
                {Object.keys(selectedPlayerCards).length > 0 && (
                  <div className="mb-4 sm:mb-6">
                    <h3 className="text-sm font-semibold text-white mb-2 flex items-center gap-2">
                      <Shield className="w-4 h-4 text-amber-400" /> Disciplinary Status
                    </h3>
                    <div className="rounded-xl border border-gray-700/50 overflow-hidden bg-[#0f0f1a] divide-y divide-gray-700/30">
                      {Object.entries(selectedPlayerCards).map(([comp, rawData]) => {
                        const data = rawData as { yellows: number; reds: number; threshold: number; suspended: number };
                        const remaining = data.threshold - (data.yellows % data.threshold);
                        const isCloseToSuspension = remaining <= 1 && (data.yellows % data.threshold) > 0;
                        return (
                          <div key={comp} className="px-3 py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-xs font-medium text-gray-300 block truncate">{comp}</span>
                              <span className="text-[10px] text-gray-500">
                                Suspension at {data.threshold} yellows
                              </span>
                            </div>
                            <div className="flex items-center gap-2 flex-shrink-0">
                              <div className="flex items-center gap-1">
                                <div className="w-2.5 h-3.5 rounded-sm bg-yellow-400" />
                                <span className="text-xs font-bold text-yellow-400">{data.yellows}</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <div className="w-2.5 h-3.5 rounded-sm bg-rose-500" />
                                <span className="text-xs font-bold text-rose-400">{data.reds}</span>
                              </div>
                              {data.suspended > 0 && (
                                <span className="text-[10px] font-bold text-rose-400 bg-rose-500/15 px-1.5 py-0.5 rounded border border-rose-500/20">
                                  {data.suspended} ban{data.suspended > 1 ? 's' : ''}
                                </span>
                              )}
                              {isCloseToSuspension && (
                                <span className="text-[10px] font-bold text-amber-400 bg-amber-500/15 px-1.5 py-0.5 rounded border border-amber-500/20 animate-pulse inline-flex items-center gap-0.5">
                                  <AlertTriangle className="w-3 h-3" /> {remaining} to ban
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Match History */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-base font-semibold text-white flex items-center gap-2"><Swords className="w-4 h-4" style={{ color: theme.primary }} /> {playerCardGoalFilter ? 'Matches with Goals / Assists' : 'Match History'}</h3>
                    <button
                      onClick={() => setPlayerCardGoalFilter(!playerCardGoalFilter)}
                      className={`text-xs px-2.5 py-1 rounded-lg border transition-colors ${playerCardGoalFilter ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400' : 'border-gray-700 text-gray-500 hover:text-gray-300'}`}
                    >
                      {playerCardGoalFilter ? 'Show All' : 'Goals & Assists Only'}
                    </button>
                  </div>
                  {/* Split mode controls */}
                  {hofSplitMode && (
                    <div className="mb-3 p-2.5 rounded-lg border border-blue-500/30 bg-blue-500/5">
                      <p className="text-[10px] text-blue-300 mb-2">Select matches that belong to the OTHER player:</p>
                      <div className="flex gap-2">
                        <input type="text" placeholder="New player name"
                          className="flex-1 bg-[#0a0a15] border border-gray-700 text-white rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                          value={hofSplitNewName} onChange={e => setHofSplitNewName(e.target.value)} />
                        <button
                          disabled={!hofSplitNewName.trim() || hofSplitSelected.size === 0}
                          onClick={() => {
                            setNotificationModal({
                              title: 'Confirm Split',
                              message: `Move ${hofSplitSelected.size} matches to "${hofSplitNewName.trim()}"?`,
                              type: 'warning',
                              showCancel: true,
                              confirmLabel: 'Split',
                              onConfirm: async () => {
                                setNotificationModal(null);
                                const res = await fetch('/api/player-split', {
                                  method: 'POST', headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({
                                    originalPlayerName: selectedPlayerCard.name,
                                    newPlayerName: hofSplitNewName.trim(),
                                    matchIdsToMove: Array.from(hofSplitSelected),
                                  }),
                                });
                                const data = await res.json();
                                if (data.success) {
                                  setHofSplitMode(false);
                                  setSelectedPlayerCard(null);
                                  if (selectedSeason) await fetchSeasonStats(selectedSeason.id, selectedCompetition);
                                  setNotificationModal({ title: 'Split Complete', message: `Moved ${data.movedCount} matches to "${hofSplitNewName.trim()}"`, type: 'success' });
                                }
                              },
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 transition-colors"
                        >Split ({hofSplitSelected.size})</button>
                      </div>
                    </div>
                  )}
                  {(() => {
                    const filteredHistory = playerCardGoalFilter
                      ? selectedPlayerHistory.filter(m => m.goals > 0 || m.assists > 0)
                      : selectedPlayerHistory;
                    return filteredHistory.length > 0 ? (
                    <div className="divide-y divide-gray-700/50 rounded-xl border border-gray-700/50 max-h-80 overflow-y-auto bg-[#0f0f1a]">
                      {filteredHistory.map(match => {
                        const isEditing = editingPlayerMatchId === match.match_id;
                        return (
                          <div key={match.match_id}>
                            <div className={cn("flex items-center justify-between p-2.5 sm:p-3 hover:bg-gray-800/50 transition-colors", hofSplitMode && "cursor-pointer", hofSplitSelected.has(match.match_id) && "bg-blue-500/15")}
                              onClick={hofSplitMode ? () => {
                                const next = new Set(hofSplitSelected);
                                if (next.has(match.match_id)) next.delete(match.match_id); else next.add(match.match_id);
                                setHofSplitSelected(next);
                              } : undefined}>
                              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                                {hofSplitMode && (
                                  <div className={cn("w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center text-[10px]",
                                    hofSplitSelected.has(match.match_id) ? "bg-blue-500 border-blue-400 text-white" : "border-gray-600"
                                  )}>{hofSplitSelected.has(match.match_id) && '✓'}</div>
                                )}
                                <span className="text-xs text-gray-500 w-16 sm:w-20 flex-shrink-0">
                                  {match.match_date ? new Date(match.match_date + 'T00:00:00').toLocaleDateString('en-GB') : '—'}
                                </span>
                                <span className="text-sm font-medium text-gray-200 truncate">{match.opponent}</span>
                                <span className="text-xs text-gray-500 flex-shrink-0 hidden sm:block">
                                  {match.goals_for}-{match.goals_against}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
                                {match.goals > 0 && (
                                  <span className="text-[10px] sm:text-xs font-semibold text-emerald-400 bg-emerald-500/15 px-1.5 sm:px-2 py-0.5 rounded-full border border-emerald-500/20">
                                    {match.goals}G
                                  </span>
                                )}
                                {match.assists > 0 && (
                                  <span className="text-[10px] sm:text-xs font-semibold text-blue-400 bg-blue-500/15 px-1.5 sm:px-2 py-0.5 rounded-full border border-blue-500/20">
                                    {match.assists}A
                                  </span>
                                )}
                                {match.yellow_cards > 0 && (
                                  <div className="w-3 h-4 rounded-sm bg-yellow-400 flex-shrink-0" title="Yellow card" />
                                )}
                                {match.red_cards > 0 && (
                                  <div className="w-3 h-4 rounded-sm bg-rose-500 flex-shrink-0" title="Red card" />
                                )}
                                {match.rating > 0 && (
                                  <span className={cn("text-[10px] sm:text-xs font-bold px-1.5 py-0.5 rounded", getRatingColor(match.rating), getRatingBg(match.rating))}>
                                    {match.rating.toFixed(1)}
                                  </span>
                                )}
                                <button
                                  className="text-gray-600 hover:text-gray-300 transition-colors p-0.5"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingPlayerMatchId(null);
                                    } else {
                                      setEditingPlayerMatchId(match.match_id);
                                      setEditingPlayerMatchStats({
                                        goals: String(match.goals),
                                        assists: String(match.assists),
                                        rating: String(match.rating),
                                        yellow_cards: String(match.yellow_cards),
                                        red_cards: String(match.red_cards),
                                      });
                                    }
                                  }}
                                  title="Edit stats"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Inline edit form */}
                            {isEditing && selectedPlayerCard && (
                              <div className="bg-gray-800/40 px-3 py-3 border-t border-gray-700/30">
                                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mb-3">
                                  <div>
                                    <label className="text-[10px] text-gray-500 block mb-0.5">Goals</label>
                                    <input type="number" min="0" className="w-full bg-[#0f0f1a] border border-gray-600 rounded px-2 py-1 text-sm text-white focus:ring-1 focus:ring-emerald-500 outline-none"
                                      value={editingPlayerMatchStats.goals}
                                      onFocus={(e) => e.target.select()}
                                      onChange={e => setEditingPlayerMatchStats(prev => ({ ...prev, goals: e.target.value }))}
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] text-gray-500 block mb-0.5">Assists</label>
                                    <input type="number" min="0" className="w-full bg-[#0f0f1a] border border-gray-600 rounded px-2 py-1 text-sm text-white focus:ring-1 focus:ring-emerald-500 outline-none"
                                      value={editingPlayerMatchStats.assists}
                                      onFocus={(e) => e.target.select()}
                                      onChange={e => setEditingPlayerMatchStats(prev => ({ ...prev, assists: e.target.value }))}
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] text-gray-500 block mb-0.5">Rating</label>
                                    <input type="number" min="0" max="10" step="0.1" className="w-full bg-[#0f0f1a] border border-gray-600 rounded px-2 py-1 text-sm text-white focus:ring-1 focus:ring-emerald-500 outline-none"
                                      value={editingPlayerMatchStats.rating}
                                      onFocus={(e) => e.target.select()}
                                      onChange={e => setEditingPlayerMatchStats(prev => ({ ...prev, rating: e.target.value }))}
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] text-yellow-400 block mb-0.5">Yellow</label>
                                    <input type="number" min="0" className="w-full bg-[#0f0f1a] border border-gray-600 rounded px-2 py-1 text-sm text-white focus:ring-1 focus:ring-emerald-500 outline-none"
                                      value={editingPlayerMatchStats.yellow_cards}
                                      onFocus={(e) => e.target.select()}
                                      onChange={e => setEditingPlayerMatchStats(prev => ({ ...prev, yellow_cards: e.target.value }))}
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] text-rose-400 block mb-0.5">Red</label>
                                    <input type="number" min="0" className="w-full bg-[#0f0f1a] border border-gray-600 rounded px-2 py-1 text-sm text-white focus:ring-1 focus:ring-emerald-500 outline-none"
                                      value={editingPlayerMatchStats.red_cards}
                                      onFocus={(e) => e.target.select()}
                                      onChange={e => setEditingPlayerMatchStats(prev => ({ ...prev, red_cards: e.target.value }))}
                                    />
                                  </div>
                                </div>
                                <div className="flex justify-end gap-2">
                                  <Button size="sm" variant="ghost" className="text-xs h-7" onClick={() => setEditingPlayerMatchId(null)}>Cancel</Button>
                                  <Button size="sm" className="text-xs h-7 bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => handleUpdatePlayerMatchStats(match.match_id, selectedPlayerCard.id)}>Save</Button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500 text-center py-6">{playerCardGoalFilter ? 'No matches with goals or assists' : 'No match data available'}</p>
                  );
                  })()}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Club Name + Season Header */}
        {selectedSeason && (
          <div style={{ order: -10 }} className="text-center py-2 relative">
            <h2 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight">
              {selectedSeason.team_name ? (TEAM_ENGLISH_NAMES[selectedSeason.team_name] || selectedSeason.team_name) : 'My Club'}
            </h2>
            <p className="text-sm sm:text-base font-medium mt-1" style={{ color: theme.primary }}>
              {selectedSeason.name}
            </p>
            <div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-1">
              <Button variant="ghost" size="sm" className="text-gray-500 hover:text-white p-1.5" onClick={() => setShowCompetitionSetup(true)} title="Edit Competitions">
                <Swords className="w-4 h-4" />
              </Button>
              <Button variant="ghost" size="sm" className="text-gray-500 hover:text-white p-1.5" onClick={() => {
                setEditSeasonName(selectedSeason.name || '');
                setEditTeamName(selectedSeason.team_name || '');
                setEditTeamColor(selectedSeason.team_color || theme.primary);
                setShowSeasonSettings(true);
              }} title="Season Settings">
                <Settings className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}

        {/* Feature Action Bar */}
        {selectedSeason && (
          <div style={{ order: -9 }} className="flex flex-wrap items-center gap-2 mb-2">
            <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white bg-[#12121c] border border-gray-800 hover:border-gray-700 text-xs gap-1.5" onClick={() => { setShowPowerRankings(true); fetchPowerRankings(); }}>
              <TrendingUp className="w-3.5 h-3.5" /> Power Rankings
            </Button>
            <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white bg-[#12121c] border border-gray-800 hover:border-gray-700 text-xs gap-1.5" onClick={() => { setShowAchievements(true); fetchAchievements(); }}>
              <Medal className="w-3.5 h-3.5" /> Achievements
            </Button>
            <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white bg-[#12121c] border border-gray-800 hover:border-gray-700 text-xs gap-1.5" onClick={() => { setShowScoutReport(true); setScoutReportOpponent(''); setScoutReportData(null); }}>
              <Search className="w-3.5 h-3.5" /> Scout Report
            </Button>
            <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white bg-[#12121c] border border-gray-800 hover:border-gray-700 text-xs gap-1.5" onClick={() => { setShowSeasonComparison(true); setComparisonSeasonIds([selectedSeason.id]); setSeasonComparisonData(null); }}>
              <BarChart3 className="w-3.5 h-3.5" /> Compare Seasons
            </Button>
            <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white bg-[#12121c] border border-gray-800 hover:border-gray-700 text-xs gap-1.5" onClick={() => setShowExportModal(true)}>
              <FileImage className="w-3.5 h-3.5" /> Export & Share
            </Button>
            <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white bg-[#12121c] border border-gray-800 hover:border-gray-700 text-xs gap-1.5" onClick={() => setShowWhatIf(true)}>
              <Sparkles className="w-3.5 h-3.5" /> What If
            </Button>
            <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white bg-[#12121c] border border-gray-800 hover:border-gray-700 text-xs gap-1.5" onClick={() => setShowHotPlayers(true)}>
              <Flame className="w-3.5 h-3.5" /> Hot Players
            </Button>
            <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white bg-[#12121c] border border-gray-800 hover:border-gray-700 text-xs gap-1.5" onClick={() => setShowSeasonAwards(true)}>
              <Award className="w-3.5 h-3.5" /> Season Awards
            </Button>
            <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white bg-[#12121c] border border-gray-800 hover:border-gray-700 text-xs gap-1.5" onClick={() => setShowTacticalDNA(true)}>
              <Activity className="w-3.5 h-3.5" /> Tactical DNA
            </Button>
            <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white bg-[#12121c] border border-gray-800 hover:border-gray-700 text-xs gap-1.5" onClick={() => { setShowPlayerCompare(true); setComparePlayer1(''); setComparePlayer2(''); }}>
              <Swords className="w-3.5 h-3.5" /> Compare Players
            </Button>
            <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white bg-[#12121c] border border-gray-800 hover:border-gray-700 text-xs gap-1.5" onClick={() => { setShowSeasonRace(true); fetchSeasonRace(); }}>
              <BarChart3 className="w-3.5 h-3.5" /> Season Race
            </Button>
          </div>
        )}

        {/* Season Totals Strip */}
        {matches.length > 0 && (
          <div id="section-totals" style={sectionStyle('section-totals')} className="grid grid-cols-3 sm:grid-cols-6 gap-2 sm:gap-3">
            <div className="bg-[#12121c] rounded-xl border border-gray-800 p-3 sm:p-4 text-center cursor-pointer hover:border-gray-700 transition-colors" onClick={() => setStatDrillDown({ title: 'Match Results', key: 'result' })}>
              <p className="text-[10px] sm:text-xs text-gray-400 font-semibold uppercase mb-1">Record</p>
              <p className="text-lg sm:text-xl font-bold">
                <span className="text-emerald-400">{seasonWins}</span>
                <span className="text-gray-500">W</span>
                {' '}<span className="text-gray-400">{seasonDraws}</span>
                <span className="text-gray-500">D</span>
                {' '}<span className="text-rose-400">{seasonLosses}</span>
                <span className="text-gray-500">L</span>
              </p>
            </div>
            <div className="bg-[#12121c] rounded-xl border border-gray-800 p-3 sm:p-4 text-center cursor-pointer hover:border-gray-700 transition-colors" onClick={() => setStatDrillDown({ title: 'Goals For', key: 'goals_for' })}>
              <p className="text-[10px] sm:text-xs text-emerald-400 font-semibold uppercase mb-1">Goals For</p>
              <p className="text-xl sm:text-2xl font-bold text-emerald-400">{seasonTotalGoalsFor}</p>
            </div>
            <div className="bg-[#12121c] rounded-xl border border-gray-800 p-3 sm:p-4 text-center cursor-pointer hover:border-gray-700 transition-colors" onClick={() => setStatDrillDown({ title: 'Goals Against', key: 'goals_against' })}>
              <p className="text-[10px] sm:text-xs text-rose-400 font-semibold uppercase mb-1">Goals Against</p>
              <p className="text-xl sm:text-2xl font-bold text-rose-400">{seasonTotalGoalsAgainst}</p>
            </div>
            <div className="bg-[#12121c] rounded-xl border border-gray-800 p-3 sm:p-4 text-center cursor-pointer hover:border-gray-700 transition-colors" onClick={() => setStatDrillDown({ title: 'Assists', key: 'assists' })}>
              <p className="text-[10px] sm:text-xs text-blue-400 font-semibold uppercase mb-1">Assists</p>
              <p className="text-xl sm:text-2xl font-bold text-blue-400">{seasonTotalAssists}</p>
            </div>
            <div className="bg-[#12121c] rounded-xl border border-gray-800 p-3 sm:p-4 text-center cursor-pointer hover:border-gray-700 transition-colors" onClick={() => setStatDrillDown({ title: 'Yellow Cards', key: 'yellow_cards' })}>
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <div className="w-3 h-4 rounded-sm bg-yellow-400" />
                <p className="text-[10px] sm:text-xs text-yellow-400 font-semibold uppercase">Yellow</p>
              </div>
              <p className="text-xl sm:text-2xl font-bold text-yellow-400">{seasonTotalYellowCards}</p>
            </div>
            <div className="bg-[#12121c] rounded-xl border border-gray-800 p-3 sm:p-4 text-center cursor-pointer hover:border-gray-700 transition-colors" onClick={() => setStatDrillDown({ title: 'Red Cards', key: 'red_cards' })}>
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <div className="w-3 h-4 rounded-sm bg-rose-500" />
                <p className="text-[10px] sm:text-xs text-rose-400 font-semibold uppercase">Red</p>
              </div>
              <p className="text-xl sm:text-2xl font-bold text-rose-400">{seasonTotalRedCards}</p>
            </div>
          </div>
        )}

        {/* Competition Analysis Button */}
        {selectedSeason && competitions.length > 2 && (
          <div className="flex justify-center">
            <button
              onClick={() => setShowCompetitionAnalysis(true)}
              className="px-4 py-2 rounded-xl border border-gray-700 bg-[#12121c] hover:bg-gray-800/80 text-sm font-medium text-gray-300 hover:text-white transition-colors flex items-center gap-2 shadow-lg shadow-black/20"
            >
              <BarChart3 className="w-4 h-4" style={{ color: theme.primary }} />
              Competition Analysis
            </button>
          </div>
        )}

        {selectedSeason && (<>
        {/* Last Match Widget */}
        <div id="section-last-match" style={sectionStyle('section-last-match')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30 cursor-pointer hover:border-gray-700 transition-colors" onClick={() => lastMatch && setViewingMatchId(lastMatch.id)}>
          <div className="px-5 py-3 border-b border-gray-800 flex items-center gap-2">
            <Swords className="w-5 h-5" style={{ color: theme.primary }} />
            <h2 className="text-lg font-bold text-white">Last Match</h2>
          </div>
          <div className="p-4 sm:p-6">
            {lastMatch ? (
              <div className="space-y-4 sm:space-y-5">
                <div className="text-center">
                  <p className={cn("text-xs font-semibold uppercase tracking-wider mb-2 sm:mb-3", getCompetitionTheme(lastMatch.competition).color)}>{lastMatch.competition}</p>
                  <div className="flex items-center justify-center gap-2 sm:gap-4">
                    <div className="text-right flex-1 min-w-0">
                      <p className="font-bold text-sm sm:text-lg text-white truncate">{selectedSeason?.team_name || 'Home'}</p>
                    </div>
                    <div className="font-bold text-2xl sm:text-3xl px-3 sm:px-5 py-1.5 sm:py-2 rounded-xl flex-shrink-0" style={{ backgroundColor: theme.primary + '25', color: theme.primary, border: `1px solid ${theme.primary}40` }}>
                      {lastMatch.goals_for} - {lastMatch.goals_against}
                    </div>
                    <div className="text-left flex-1 min-w-0">
                      <p className="font-bold text-sm sm:text-lg text-white truncate cursor-pointer hover:underline transition-colors" onClick={(e) => { e.stopPropagation(); fetchOpponentH2H(lastMatch.opponent); }}>{lastMatch.opponent}</p>
                    </div>
                  </div>
                </div>

                {lastMatch.scorers && lastMatch.scorers.length > 0 && (
                  <div className="bg-[#0f0f1a] rounded-lg p-3 text-sm border border-gray-800">
                    <p className="text-gray-500 font-medium mb-2 flex items-center gap-1">
                      <Target className="w-3 h-3" /> Goalscorers
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {lastMatch.scorers.map((scorer, idx) => {
                        const penCount = lastMatch.goal_events?.filter(ge => ge.player_name === scorer.name && ge.is_penalty).length || 0;
                        return (
                          <span key={idx} className="bg-emerald-500/10 border border-emerald-500/20 px-2 py-1 rounded text-emerald-400 font-medium text-xs cursor-pointer hover:bg-emerald-500/20 transition-colors" onClick={(e) => { e.stopPropagation(); navigateToPlayer(scorer.name); }}>
                            {getLastName(scorer.name)} {scorer.goals > 1 ? `(${scorer.goals})` : ''}{penCount > 0 ? ` (${penCount === scorer.goals ? 'pen' : penCount + ' pen'})` : ''}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-3 border-t border-gray-800">
                  <div className="text-center">
                    <p className="text-xs text-gray-500 flex items-center justify-center gap-1"><Timer className="w-3 h-3" /> Possession</p>
                    <p className="font-semibold text-white">{lastMatch.possession}%</p>
                  </div>
                  <div className="text-center">
                    <p className="text-xs text-gray-500 flex items-center justify-center gap-1"><TrendingUp className="w-3 h-3" /> xG</p>
                    <p className="font-semibold text-white">{lastMatch.xg}</p>
                  </div>
                  <div className="text-center">
                    <p className="text-xs text-gray-500 flex items-center justify-center gap-1"><Activity className="w-3 h-3" /> OPPDA</p>
                    <p className="font-semibold text-white">{lastMatch.oppda}</p>
                  </div>
                  <div className="text-center">
                    <p className="text-xs text-gray-500 flex items-center justify-center gap-1"><Zap className="w-3 h-3" /> Shot Conv.</p>
                    <p className="font-semibold text-white">{lastMatch.total_shots > 0 ? ((lastMatch.goals_for / lastMatch.total_shots) * 100).toFixed(1) : '0'}%</p>
                  </div>
                </div>

                <button
                  onClick={(e) => { e.stopPropagation(); setShowLastMatchAdvanced(!showLastMatchAdvanced); }}
                  className="w-full text-sm font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1 py-2 rounded-lg"
                  style={{ color: theme.primary }}
                >
                  {showLastMatchAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  {showLastMatchAdvanced ? 'Hide' : 'Show'} Advanced Stats
                </button>

                {showLastMatchAdvanced && (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2 border-t border-gray-800">
                    <div className="text-center">
                      <p className="text-xs text-gray-500">Shots on Target</p>
                      <p className="font-semibold text-white">{lastMatch.shots_on_target || 0}/{lastMatch.total_shots || 0}</p>
                    </div>
                    <div className="text-center">
                      <p className="text-xs text-gray-500">Penalties</p>
                      <p className="font-semibold text-white">{lastMatch.penalties_scored || 0}/{lastMatch.penalties_won || 0}</p>
                    </div>
                    <div className="text-center">
                      <p className="text-xs text-gray-500">Corners</p>
                      <p className="font-semibold text-white">{lastMatch.corners || 0}</p>
                    </div>
                    <div className="text-center">
                      <p className="text-xs text-gray-500">Fouls</p>
                      <p className="font-semibold text-white">{lastMatch.fouls || 0}</p>
                    </div>
                    <div className="text-center">
                      <p className="text-xs text-gray-500">Crossing</p>
                      <p className="font-semibold text-white">{lastMatch.crosses_total > 0 ? `${((lastMatch.crosses_completed / lastMatch.crosses_total) * 100).toFixed(1)}%` : '-'}</p>
                    </div>
                    <div className="text-center">
                      <p className="text-xs text-gray-500">Clear Cut Chances</p>
                      <p className="font-semibold text-white">{lastMatch.clear_cut_chances || 0}</p>
                    </div>
                    <div className="text-center">
                      <p className="text-xs text-gray-500">Pass Accuracy</p>
                      <p className="font-semibold text-white">{lastMatch.pass_accuracy ? `${lastMatch.pass_accuracy}%` : '-'}</p>
                    </div>
                    <div className="text-center">
                      <p className="text-xs text-gray-500">Woodwork</p>
                      <p className="font-semibold text-white">{lastMatch.woodwork || 0}</p>
                    </div>
                    <div className="text-center">
                      <p className="text-xs text-gray-500">Final Third Passes</p>
                      <p className="font-semibold text-white">{lastMatch.final_third_passes || 0}</p>
                    </div>
                    <div className="text-center">
                      <p className="text-xs text-gray-500">Offsides</p>
                      <p className="font-semibold text-white">{lastMatch.offsides || 0}</p>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center text-gray-500 py-4">
                No matches recorded yet.
              </div>
            )}
          </div>
        </div>

        {/* Matches List */}
        <div id="section-matches" style={sectionStyle('section-matches')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
          <div className="px-5 py-3 border-b border-gray-800 flex items-center gap-2">
            <Calendar className="w-5 h-5" style={{ color: theme.primary }} />
            <h2 className="text-lg font-bold text-white">Matches</h2>
            <span className="text-xs text-gray-500 bg-gray-800 px-2 py-0.5 rounded-full">{matches.length} played</span>
            <div className="ml-auto flex items-center gap-2">
              {bulkDeleteMode ? (
                <>
                  <span className="text-xs text-gray-400">{selectedMatchIds.size} selected</span>
                  <Button
                    variant="ghost" size="sm"
                    className="text-xs text-gray-400 hover:text-white"
                    onClick={() => {
                      if (selectedMatchIds.size === matches.length) {
                        setSelectedMatchIds(new Set());
                      } else {
                        setSelectedMatchIds(new Set(matches.map(m => m.id)));
                      }
                    }}
                  >
                    {selectedMatchIds.size === matches.length ? 'Deselect All' : 'Select All'}
                  </Button>
                  <Button
                    variant="ghost" size="sm"
                    className="text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-500/10"
                    onClick={handleBulkDeleteMatches}
                    disabled={selectedMatchIds.size === 0}
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-1" /> Delete ({selectedMatchIds.size})
                  </Button>
                  <Button variant="ghost" size="sm" className="text-xs text-gray-400 hover:text-white" onClick={() => { setBulkDeleteMode(false); setSelectedMatchIds(new Set()); }}>
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </>
              ) : (
                matches.length > 0 && (
                  <Button variant="ghost" size="sm" className="text-xs text-gray-500 hover:text-white" onClick={() => { setBulkDeleteMode(true); setSelectedMatchIds(new Set()); setShowAllMatches(true); }}>
                    <Edit2 className="w-3.5 h-3.5 mr-1" /> Edit
                  </Button>
                )
              )}
            </div>
          </div>
          {matches.length > 0 && (
            <div className="px-3 sm:px-4 py-2 border-b border-gray-800/60 flex flex-wrap gap-1.5 items-center overflow-x-auto">
              <span className="text-[10px] text-gray-500 uppercase font-semibold mr-1">Sort:</span>
              {[
                { key: 'date', label: 'Date' },
                { key: 'opponent', label: 'Opponent' },
                { key: 'result', label: 'Result' },
                { key: 'goals_for', label: 'GF' },
                { key: 'goals_against', label: 'GA' },
                { key: 'possession', label: 'Poss' },
                { key: 'xg', label: 'xG' },
                { key: 'competition', label: 'Comp' },
              ].map(s => (
                <button
                  key={s.key}
                  className={cn("text-[10px] sm:text-xs px-2 py-1 rounded-md transition-colors border", matchSortKey === s.key ? 'bg-gray-700/60 border-gray-600 text-white' : 'bg-gray-800/30 border-gray-800 text-gray-500 hover:text-gray-300 hover:bg-gray-800/50')}
                  onClick={() => {
                    if (matchSortKey === s.key) setMatchSortDir(matchSortDir === 'asc' ? 'desc' : 'asc');
                    else { setMatchSortKey(s.key); setMatchSortDir(s.key === 'date' ? 'desc' : 'desc'); }
                  }}
                >
                  {s.label}
                  {matchSortKey === s.key && <span className="ml-0.5">{matchSortDir === 'asc' ? '↑' : '↓'}</span>}
                </button>
              ))}
            </div>
          )}
          <div className="p-0">
            {matches.length > 0 ? (
              <div className="divide-y divide-gray-800/80 max-h-[600px] overflow-y-auto">
                {(() => {
                  const sorted = matches.slice().sort((a, b) => {
                    const dir = matchSortDir === 'asc' ? 1 : -1;
                    if (matchSortKey === 'date') return dir * ((a.match_date || '').localeCompare(b.match_date || ''));
                    if (matchSortKey === 'opponent') return dir * a.opponent.localeCompare(b.opponent);
                    if (matchSortKey === 'result') {
                      const rA = a.goals_for - a.goals_against;
                      const rB = b.goals_for - b.goals_against;
                      return dir * (rA - rB);
                    }
                    if (matchSortKey === 'goals_for') return dir * (a.goals_for - b.goals_for);
                    if (matchSortKey === 'goals_against') return dir * (a.goals_against - b.goals_against);
                    if (matchSortKey === 'possession') return dir * (a.possession - b.possession);
                    if (matchSortKey === 'xg') return dir * ((a.xg || 0) - (b.xg || 0));
                    if (matchSortKey === 'competition') return dir * a.competition.localeCompare(b.competition);
                    return 0;
                  });
                  const displayedMatches = showAllMatches ? sorted : sorted.slice(0, 5);
                  return displayedMatches;
                })().map((match) => {
                  const isExpanded = expandedMatchId === match.id;
                  const result = match.goals_for > match.goals_against ? 'W' : match.goals_for < match.goals_against ? 'L' : 'D';
                  const resultColor = result === 'W' ? 'text-emerald-400 bg-emerald-500/15 border-emerald-500/20' : result === 'L' ? 'text-rose-400 bg-rose-500/15 border-rose-500/20' : 'text-gray-400 bg-gray-700/50 border-gray-600/30';
                  return (
                    <div key={match.id} className="transition-colors">
                      <div
                        className="px-3 sm:px-4 py-2.5 sm:py-3 hover:bg-gray-800/40 cursor-pointer flex items-center justify-between group"
                        onClick={() => {
                          if (bulkDeleteMode) {
                            setSelectedMatchIds(prev => {
                              const next = new Set(prev);
                              if (next.has(match.id)) next.delete(match.id);
                              else next.add(match.id);
                              return next;
                            });
                          } else {
                            setViewingMatchId(match.id);
                          }
                        }}
                      >
                        <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
                          {bulkDeleteMode && (
                            <div className={cn("w-5 h-5 rounded border-2 flex-shrink-0 flex items-center justify-center transition-colors",
                              selectedMatchIds.has(match.id) ? "border-rose-500 bg-rose-500" : "border-gray-600 hover:border-gray-400"
                            )}>
                              {selectedMatchIds.has(match.id) && <span className="text-white text-xs font-bold">✓</span>}
                            </div>
                          )}
                          <span className={`text-xs font-bold px-1.5 sm:px-2 py-0.5 rounded border flex-shrink-0 ${resultColor}`}>{result}</span>
                          <div className="text-xs text-gray-500 w-16 sm:w-20 flex-shrink-0 hidden sm:block">
                            {match.match_date ? new Date(match.match_date + 'T00:00:00').toLocaleDateString('en-GB') : '—'}
                          </div>
                          <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0">
                            <span className="font-bold text-sm flex-shrink-0" style={{ color: theme.primary }}>{match.goals_for}–{match.goals_against}</span>
                            {match.venue && match.venue !== 'home' && (
                              <span className={cn("text-[9px] font-bold px-1 py-0.5 rounded flex-shrink-0",
                                match.venue === 'away' ? 'bg-blue-500/15 text-blue-400' : 'bg-gray-600/30 text-gray-400'
                              )}>
                                {match.venue === 'away' ? 'AWY' : 'NTL'}
                              </span>
                            )}
                            <span className="text-sm text-gray-300 truncate cursor-pointer hover:text-white hover:underline transition-colors" onClick={(e) => { e.stopPropagation(); fetchOpponentH2H(match.opponent); }}>{match.opponent}</span>
                          </div>
                          <span className={cn("text-xs font-medium px-1.5 py-0.5 rounded border flex-shrink-0 hidden sm:block", getCompetitionTheme(match.competition).bg, getCompetitionTheme(match.competition).border, getCompetitionTheme(match.competition).color)}>{match.competition}</span>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0 ml-1">
                          {isExpanded ? <ChevronUp className="w-4 h-4 text-gray-500" /> : <ChevronDown className="w-4 h-4 text-gray-500" />}
                          <Button
                            variant="ghost" size="sm"
                            className="opacity-0 group-hover:opacity-100 transition-opacity text-gray-500 hover:text-white hidden sm:flex"
                            onClick={(e) => { e.stopPropagation(); setViewingMatchId(match.id); }}
                            title="Edit match"
                          >
                            <Edit2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>

                      {/* Expandable stats panel */}
                      {isExpanded && (
                        <div className="bg-[#0f0f1a] border-t border-gray-800 px-3 sm:px-4 py-3 sm:py-4">
                          {/* Mobile: show date + competition + edit button */}
                          <div className="flex items-center justify-between sm:hidden mb-3 pb-2 border-b border-gray-800">
                            <div className="text-xs text-gray-500">
                              {match.match_date ? new Date(match.match_date + 'T00:00:00').toLocaleDateString('en-GB') : '—'} · <span className={getCompetitionTheme(match.competition).color}>{match.competition}</span>
                            </div>
                            <Button
                              variant="ghost" size="sm"
                              className="text-gray-500 hover:text-white p-1"
                              onClick={(e) => { e.stopPropagation(); setViewingMatchId(match.id); }}
                            >
                              <Edit2 className="w-4 h-4" />
                            </Button>
                          </div>
                          {(match.opponent_manager || match.opponent_formation) && (
                            <div className="flex items-center gap-2 mb-3 flex-wrap">
                              {match.opponent_manager && (() => {
                                const record = managerRecordMap[match.opponent_manager];
                                return (
                                  <button
                                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-gray-800/50 border border-gray-700/30 text-xs text-gray-300 hover:bg-gray-700/50 hover:text-white transition-colors"
                                    onClick={(e) => { e.stopPropagation(); setSelectedManager(match.opponent_manager); }}
                                  >
                                    <UserCircle className="w-3 h-3" /> {match.opponent_manager}
                                    {record && record.allTime && (
                                      <span className="text-[10px] text-gray-500 ml-0.5">
                                        (<span className="text-emerald-400">{record.allTime.wins}W</span>{' '}
                                        <span className="text-gray-400">{record.allTime.draws}D</span>{' '}
                                        <span className="text-red-400">{record.allTime.losses}L</span>)
                                      </span>
                                    )}
                                  </button>
                                );
                              })()}
                              {match.opponent_formation && (
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-purple-500/10 border border-purple-500/30 text-xs text-purple-300">
                                  {match.opponent_formation}
                                </span>
                              )}
                            </div>
                          )}
                          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 sm:gap-4 mb-3">
                            <div className="text-center bg-gray-800/30 rounded-lg p-2">
                              <p className="text-xs text-gray-500 mb-0.5 flex items-center justify-center gap-1"><Timer className="w-3 h-3" /> Possession</p>
                              <p className="font-semibold text-white">{match.possession}%</p>
                            </div>
                            <div className="text-center bg-gray-800/30 rounded-lg p-2">
                              <p className="text-xs text-gray-500 mb-0.5 flex items-center justify-center gap-1"><TrendingUp className="w-3 h-3" /> xG</p>
                              <p className="font-semibold text-white">{match.xg}</p>
                            </div>
                            <div className="text-center bg-gray-800/30 rounded-lg p-2">
                              <p className="text-xs text-gray-500 mb-0.5 flex items-center justify-center gap-1"><Activity className="w-3 h-3" /> OPPDA</p>
                              <p className="font-semibold text-white">{match.oppda}</p>
                            </div>
                            <div className="text-center bg-gray-800/30 rounded-lg p-2">
                              <p className="text-xs text-gray-500 mb-0.5 flex items-center justify-center gap-1"><Zap className="w-3 h-3" /> Shot Conv.</p>
                              <p className="font-semibold text-white">{match.total_shots > 0 ? ((match.goals_for / match.total_shots) * 100).toFixed(1) : '0'}%</p>
                            </div>
                            {match.possession > 0 && (() => {
                              const dom = calcMatchDominance(match);
                              return (
                                <div className="text-center bg-gray-800/30 rounded-lg p-2 col-span-2 md:col-span-1 relative group/dom">
                                  <p className="text-xs text-gray-500 mb-0.5 flex items-center justify-center gap-1"><Crown className="w-3 h-3" /> Dominance</p>
                                  <p className={cn("font-semibold", dom.score >= 70 ? 'text-emerald-400' : dom.score >= 50 ? 'text-amber-400' : 'text-rose-400')}>{dom.score.toFixed(1)}</p>
                                  <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/dom:block z-20 w-48 bg-[#1a1a2e] border border-gray-700 rounded-lg p-2 shadow-xl">
                                    {dom.breakdown.map(f => (
                                      <div key={f.label} className="flex justify-between text-[10px] text-gray-300 py-0.5">
                                        <span>{f.label}: {f.value}{f.label === 'Possession' || f.label === 'Pass Accuracy' ? '%' : ''}</span>
                                        <span className={f.contribution >= 70 ? 'text-emerald-400' : f.contribution >= 50 ? 'text-amber-400' : 'text-rose-400'}>{f.contribution}%</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>

                          <button
                            onClick={(e) => { e.stopPropagation(); setAdvancedStatsMatchId(advancedStatsMatchId === match.id ? null : match.id); }}
                            className="w-full text-xs font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1 py-1.5 rounded-lg"
                            style={{ color: theme.primary }}
                          >
                            {advancedStatsMatchId === match.id ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            {advancedStatsMatchId === match.id ? 'Hide' : 'Show'} Advanced Stats
                          </button>

                          {advancedStatsMatchId === match.id && (
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3 pt-2 border-t border-gray-800">
                              <div className="text-center">
                                <p className="text-xs text-gray-500">Shots on Target</p>
                                <p className="font-semibold text-white text-sm">{match.shots_on_target || 0}/{match.total_shots || 0}</p>
                              </div>
                              <div className="text-center">
                                <p className="text-xs text-gray-500">Penalties</p>
                                <p className="font-semibold text-white text-sm">{match.penalties_scored || 0}/{match.penalties_won || 0}</p>
                              </div>
                              <div className="text-center">
                                <p className="text-xs text-gray-500">Corners</p>
                                <p className="font-semibold text-white text-sm">{match.corners || 0}</p>
                              </div>
                              <div className="text-center">
                                <p className="text-xs text-gray-500">Fouls</p>
                                <p className="font-semibold text-white text-sm">{match.fouls || 0}</p>
                              </div>
                              <div className="text-center">
                                <p className="text-xs text-gray-500">Crossing</p>
                                <p className="font-semibold text-white text-sm">{match.crosses_total > 0 ? `${((match.crosses_completed / match.crosses_total) * 100).toFixed(1)}%` : '-'}</p>
                              </div>
                              <div className="text-center">
                                <p className="text-xs text-gray-500">Clear Cut Chances</p>
                                <p className="font-semibold text-white text-sm">{match.clear_cut_chances || 0}</p>
                              </div>
                              <div className="text-center">
                                <p className="text-xs text-gray-500">Pass Accuracy</p>
                                <p className="font-semibold text-white text-sm">{match.pass_accuracy ? `${match.pass_accuracy}%` : '-'}</p>
                              </div>
                              <div className="text-center">
                                <p className="text-xs text-gray-500">Woodwork</p>
                                <p className="font-semibold text-white text-sm">{match.woodwork || 0}</p>
                              </div>
                              <div className="text-center">
                                <p className="text-xs text-gray-500">Final Third Passes</p>
                                <p className="font-semibold text-white text-sm">{match.final_third_passes || 0}</p>
                              </div>
                              <div className="text-center">
                                <p className="text-xs text-gray-500">Offsides</p>
                                <p className="font-semibold text-white text-sm">{match.offsides || 0}</p>
                              </div>
                            </div>
                          )}

                          {match.player_stats && match.player_stats.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-2 pt-2 border-t border-gray-800">
                              <span className="text-xs text-gray-500 mr-1">Players:</span>
                              {match.player_stats.map(ps => {
                                const penGoals = match.goal_events?.filter(ge => ge.player_name === ps.name && ge.is_penalty).length || 0;
                                return (
                                  <span key={ps.player_id} className="text-xs bg-gray-800/50 border border-gray-700/50 px-2 py-0.5 rounded text-gray-300 cursor-pointer hover:bg-gray-700/50 transition-colors" onClick={() => navigateToPlayer(ps.name)}>
                                    {ps.name}
                                    {ps.goals > 0 && <span className="text-emerald-400 font-bold ml-1">G{ps.goals}{penGoals > 0 ? <span className="text-amber-400 font-normal ml-0.5">({penGoals}P)</span> : ''}</span>}
                                    {ps.assists > 0 && <span className="text-blue-400 font-bold ml-1">A{ps.assists}</span>}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                {matches.length > 5 && (
                  <button
                    className="w-full py-2.5 text-sm font-medium text-gray-400 hover:text-white hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1.5"
                    onClick={() => setShowAllMatches(!showAllMatches)}
                  >
                    {showAllMatches ? (
                      <><ChevronUp className="w-4 h-4" /> Show Last 5</>
                    ) : (
                      <><ChevronDown className="w-4 h-4" /> Show All {matches.length} Matches</>
                    )}
                  </button>
                )}
              </div>
            ) : (
              <div className="text-center text-gray-500 py-8">
                No matches recorded yet.
              </div>
            )}
          </div>
        </div>

            {/* Team Stats Grid */}
            <div id="section-advanced-stats" style={sectionStyle('section-advanced-stats')}>
              <h2 className="text-xl font-bold mb-4 flex items-center gap-2 text-white">
                <Activity className="w-5 h-5" style={{ color: theme.primary }} />
                Advanced Team Metrics (Season Avg)
              </h2>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                <StatCard
                  title="Avg Possession"
                  value={teamStats?.average_possession ? `${teamStats.average_possession}%` : '-'}
                  icon={<Users className="w-4 h-4 text-blue-500" />}
                  trend="higher is better"
                  onClick={() => setStatDrillDown({ title: 'Possession', key: 'possession' })}
                />
                <StatCard
                  title="Shot Conversion"
                  value={teamStats?.shot_conversion ? `${teamStats.shot_conversion}%` : '-'}
                  icon={<Target className="w-4 h-4 text-emerald-500" />}
                  trend="higher is better"
                  onClick={() => setStatDrillDown({ title: 'Shot Conversion', key: 'shot_conversion' })}
                />
                <StatCard
                  title="Shots on Target"
                  value={teamStats?.shots_on_target_pct ? `${teamStats.shots_on_target_pct}%` : '-'}
                  icon={<Target className="w-4 h-4 text-cyan-500" />}
                  trend="higher is better"
                  subtitle={teamStats?.total_shots ? `${teamStats.total_shots_on_target || 0}/${teamStats.total_shots} total` : undefined}
                  onClick={() => setStatDrillDown({ title: 'Shots on Target', key: 'shots_on_target' })}
                />
                <StatCard
                  title="Expected Goals (xG)"
                  value={teamStats?.xg ? teamStats.xg : '-'}
                  icon={<Trophy className="w-4 h-4 text-amber-500" />}
                  trend="higher is better"
                  onClick={() => setStatDrillDown({ title: 'Expected Goals (xG)', key: 'xg' })}
                />
                <StatCard
                  title="OPPDA"
                  value={teamStats?.oppda ? teamStats.oppda : '-'}
                  icon={<Activity className="w-4 h-4 text-rose-500" />}
                  trend="lower is better"
                  subtitle="Passes Per Defensive Action"
                  onClick={() => setStatDrillDown({ title: 'OPPDA', key: 'oppda' })}
                />
                <StatCard
                  title="Penalties"
                  value={teamStats?.penalties_won != null ? `${teamStats.penalties_scored || 0}/${teamStats.penalties_won}` : '-'}
                  icon={<Target className="w-4 h-4 text-green-400" />}
                  trend="scored / won"
                  onClick={() => setStatDrillDown({ title: 'Penalties', key: 'penalties' })}
                />
                <StatCard
                  title="Avg Corners"
                  value={teamStats?.avg_corners || '-'}
                  icon={<Flame className="w-4 h-4 text-yellow-400" />}
                  trend="per match"
                  onClick={() => setStatDrillDown({ title: 'Corners', key: 'corners' })}
                />
                <StatCard
                  title="Avg Fouls"
                  value={teamStats?.avg_fouls || '-'}
                  icon={<Shield className="w-4 h-4 text-red-400" />}
                  trend="per match"
                  subtitle="lower is better"
                  onClick={() => setStatDrillDown({ title: 'Fouls', key: 'fouls' })}
                />
                <StatCard
                  title="Crossing Accuracy"
                  value={teamStats?.crossing_accuracy ? `${teamStats.crossing_accuracy}%` : '-'}
                  icon={<TrendingUp className="w-4 h-4 text-indigo-400" />}
                  trend="higher is better"
                  subtitle={teamStats?.total_crosses_total ? `${teamStats.total_crosses_completed || 0}/${teamStats.total_crosses_total} total` : undefined}
                  onClick={() => setStatDrillDown({ title: 'Crossing Accuracy', key: 'crossing' })}
                />
                <StatCard
                  title="Clear Cut Chances"
                  value={teamStats?.avg_clear_cut_chances || '-'}
                  icon={<Zap className="w-4 h-4 text-orange-400" />}
                  trend="per match"
                  onClick={() => setStatDrillDown({ title: 'Clear Cut Chances', key: 'clear_cut_chances' })}
                />
                <StatCard
                  title="Pass Accuracy"
                  value={teamStats?.avg_pass_accuracy ? `${teamStats.avg_pass_accuracy}%` : '-'}
                  icon={<Activity className="w-4 h-4 text-teal-400" />}
                  trend="higher is better"
                  onClick={() => setStatDrillDown({ title: 'Pass Accuracy', key: 'pass_accuracy' })}
                />
                <StatCard
                  title="Avg Woodwork"
                  value={teamStats?.avg_woodwork || '-'}
                  icon={<Target className="w-4 h-4 text-amber-300" />}
                  trend="per match"
                  onClick={() => setStatDrillDown({ title: 'Woodwork', key: 'woodwork' })}
                />
                <StatCard
                  title="Final Third Passes"
                  value={teamStats?.avg_final_third_passes || '-'}
                  icon={<TrendingUp className="w-4 h-4 text-purple-400" />}
                  trend="per match avg"
                  onClick={() => setStatDrillDown({ title: 'Final Third Passes', key: 'final_third_passes' })}
                />
                <StatCard
                  title="Avg Offsides"
                  value={teamStats?.avg_offsides || '-'}
                  icon={<Shield className="w-4 h-4 text-gray-400" />}
                  trend="per match"
                  subtitle="lower is better"
                  onClick={() => setStatDrillDown({ title: 'Offsides', key: 'offsides' })}
                />
                <StatCard
                  title="Own Goals"
                  value={teamStats?.total_own_goals ?? 0}
                  icon={<Swords className="w-4 h-4 text-rose-400" />}
                  trend="total (opponent o.g.)"
                  onClick={() => setStatDrillDown({ title: 'Own Goals', key: 'own_goals' })}
                />
              </div>
            </div>

            {/* Player Search */}
            {playerStats.length > 0 && (
              <div id="section-player-search" style={sectionStyle('section-player-search')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
                <div className="px-5 py-3 border-b border-gray-800 flex items-center gap-2">
                  <Search className="w-5 h-5 text-blue-400" />
                  <input
                    type="text"
                    placeholder="Search players..."
                    className="flex-1 bg-transparent text-white text-sm outline-none placeholder-gray-500"
                    value={seasonPlayerSearch}
                    onChange={e => setSeasonPlayerSearch(e.target.value)}
                  />
                  {seasonPlayerSearch && (
                    <button onClick={() => setSeasonPlayerSearch('')} className="text-gray-500 hover:text-white"><X className="w-4 h-4" /></button>
                  )}
                </div>
                {seasonPlayerSearch.trim() && (() => {
                  const query = seasonPlayerSearch.toLowerCase().trim();
                  const results = playerStats.filter(p => p.name.toLowerCase().includes(query));
                  return results.length > 0 ? (
                    <div className="divide-y divide-gray-800/50 max-h-60 overflow-y-auto">
                      {results.map((p) => (
                        <button key={p.name} className="w-full px-5 py-2.5 flex items-center gap-3 hover:bg-gray-800/30 transition-colors text-left"
                          onClick={() => { handlePlayerClick(p); setSeasonPlayerSearch(''); }}>
                          <div className="flex-1 min-w-0">
                            <span className="text-sm font-medium text-white truncate block">{p.name}</span>
                            <span className="text-[10px] text-gray-500">{p.matches_played} apps</span>
                          </div>
                          <div className="flex gap-2 text-[10px]">
                            {p.goals > 0 && <span className="text-emerald-400 font-bold">{p.goals}G</span>}
                            {p.assists > 0 && <span className="text-blue-400 font-bold">{p.assists}A</span>}
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="px-5 py-4 text-center text-gray-500 text-sm">No players found</div>
                  );
                })()}
              </div>
            )}

            {/* Player Stats Section */}
            {(topScorers.length > 0 || topAssisters.length > 0) && (
              <div id="section-top-scorers" style={sectionStyle('section-top-scorers')} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {topScorers.length > 0 && (
                  <div className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
                    <div className="px-5 py-3 border-b border-gray-800 flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <Target className="w-5 h-5 text-emerald-400" />
                        <h3 className="text-lg font-bold text-white">Top Scorers</h3>
                      </span>
                      <span className="text-xs font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                        {topScorers.reduce((a, p) => a + p.goals, 0)} total
                      </span>
                    </div>
                    <div className="divide-y divide-gray-800/50">
                      {displayedScorers.map((p, i) => (
                        <button key={p.name} className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-gray-800/30 transition-colors text-left" onClick={() => handlePlayerClick(p)}>
                          <span className={cn("w-5 text-center font-bold text-xs", i === 0 ? 'text-amber-400' : i === 1 ? 'text-gray-300' : i === 2 ? 'text-amber-700' : 'text-gray-600')}>
                            {i + 1}
                          </span>
                          <div className="flex-1 min-w-0">
                            <span className="text-sm font-medium text-white truncate block">{p.name}</span>
                            <span className="text-[10px] text-gray-500">{p.matches_played} apps</span>
                          </div>
                          <span className="text-sm font-bold text-emerald-400">{p.goals}</span>
                        </button>
                      ))}
                    </div>
                    {topScorers.length > 5 && (
                      <button
                        onClick={() => setShowAllScorers(!showAllScorers)}
                        className="w-full p-2.5 text-xs font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1 border-t border-gray-800"
                        style={{ color: theme.primary }}
                      >
                        {showAllScorers ? <><ChevronUp className="w-3.5 h-3.5" /> Show Top 5</> : <><ChevronDown className="w-3.5 h-3.5" /> View All {topScorers.length}</>}
                      </button>
                    )}
                  </div>
                )}
                {topAssisters.length > 0 && (
                  <div className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
                    <div className="px-5 py-3 border-b border-gray-800 flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <TrendingUp className="w-5 h-5 text-blue-400" />
                        <h3 className="text-lg font-bold text-white">Top Assisters</h3>
                      </span>
                      <span className="text-xs font-bold text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-full">
                        {topAssisters.reduce((a, p) => a + p.assists, 0)} total
                      </span>
                    </div>
                    <div className="divide-y divide-gray-800/50">
                      {displayedAssisters.map((p, i) => (
                        <button key={p.name} className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-gray-800/30 transition-colors text-left" onClick={() => handlePlayerClick(p)}>
                          <span className={cn("w-5 text-center font-bold text-xs", i === 0 ? 'text-amber-400' : i === 1 ? 'text-gray-300' : i === 2 ? 'text-amber-700' : 'text-gray-600')}>
                            {i + 1}
                          </span>
                          <div className="flex-1 min-w-0">
                            <span className="text-sm font-medium text-white truncate block">{p.name}</span>
                            <span className="text-[10px] text-gray-500">{p.matches_played} apps</span>
                          </div>
                          <span className="text-sm font-bold text-blue-400">{p.assists}</span>
                        </button>
                      ))}
                    </div>
                    {topAssisters.length > 5 && (
                      <button
                        onClick={() => setShowAllAssisters(!showAllAssisters)}
                        className="w-full p-2.5 text-xs font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1 border-t border-gray-800"
                        style={{ color: theme.primary }}
                      >
                        {showAllAssisters ? <><ChevronUp className="w-3.5 h-3.5" /> Show Top 5</> : <><ChevronDown className="w-3.5 h-3.5" /> View All {topAssisters.length}</>}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Player Ratings Table */}
            {playerStats.some(p => p.avg_rating && p.avg_rating > 0 && p.matches_played >= 20) && (() => {
              const ratedPlayers = [...playerStats]
                .filter(p => p.avg_rating && p.avg_rating > 0 && p.matches_played >= 20)
                .sort((a, b) => (b.avg_rating || 0) - (a.avg_rating || 0))
                .slice(0, 5);
              if (ratedPlayers.length === 0) return null;
              return (
                <div id="section-ratings" style={sectionStyle('section-ratings')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
                  <div className="px-5 py-3 border-b border-gray-800 flex items-center justify-between">
                    <span className="flex items-center gap-2">
                      <Star className="w-5 h-5 text-amber-400" />
                      <h3 className="text-lg font-bold text-white">Player Ratings</h3>
                    </span>
                    <button
                      onClick={() => setShowAllRatings(true)}
                      className="text-xs font-medium px-3 py-1 rounded-lg border border-gray-700 text-gray-300 hover:bg-gray-800 transition-colors"
                    >
                      View All
                    </button>
                  </div>
                  <div className="divide-y divide-gray-800/50">
                    {ratedPlayers.map((p, i) => {
                      const rating = p.avg_rating || 0;
                      const ratingColor = getRatingColor(rating);
                      const ratingBg = getRatingBg(rating);
                      return (
                        <button key={p.name} className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-gray-800/30 transition-colors text-left" onClick={() => handlePlayerClick(p)}>
                          <span className={cn("w-5 text-center font-bold text-xs", i === 0 ? 'text-amber-400' : i === 1 ? 'text-gray-300' : i === 2 ? 'text-amber-700' : 'text-gray-600')}>
                            {i + 1}
                          </span>
                          <div className="flex-1 min-w-0">
                            <span className="text-sm font-medium text-white truncate block">{p.name}</span>
                            <span className="text-[10px] text-gray-500">{p.matches_played} apps</span>
                          </div>
                          <span className={`font-bold text-sm px-2 py-0.5 rounded-lg border ${ratingColor} ${ratingBg}`}>
                            {rating.toFixed(2)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Momentum / Form Toggle */}
            {matches.length > 0 && (() => {
              return (
                <div id="section-momentum-form" style={sectionStyle('section-momentum-form')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
                  <div className="px-5 py-3 border-b border-gray-800 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-5 h-5" style={{ color: theme.primary }} />
                      <h2 className="text-lg font-bold text-white">{showMomentumOrForm === 'momentum' ? 'Momentum' : 'Form Guide'}</h2>
                    </div>
                    <div className="flex items-center gap-1 bg-gray-800/60 rounded-lg p-0.5">
                      <button
                        onClick={() => setShowMomentumOrForm('momentum')}
                        className={cn(
                          "px-3 py-1 text-xs font-medium rounded-md transition-colors",
                          showMomentumOrForm === 'momentum' ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-300'
                        )}
                      >
                        Momentum
                      </button>
                      <button
                        onClick={() => setShowMomentumOrForm('form')}
                        className={cn(
                          "px-3 py-1 text-xs font-medium rounded-md transition-colors",
                          showMomentumOrForm === 'form' ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-300'
                        )}
                      >
                        Form
                      </button>
                    </div>
                  </div>
                  <div className="p-2 sm:p-4">
                    {showMomentumOrForm === 'momentum' ? (() => {
                      const momentumData = matches.slice(-10).map((m, idx) => {
                        const result = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                        const rawDiff = m.goals_for - m.goals_against;
                        return {
                          id: m.id,
                          opponent: m.opponent,
                          uniqueKey: `${m.opponent}_${idx}`,
                          diff: result === 'D' ? -0.4 : rawDiff,
                          result,
                          score: `${m.goals_for}-${m.goals_against}`,
                          goals_for: m.goals_for,
                          goals_against: m.goals_against,
                          competition: m.competition,
                          match_date: m.match_date,
                        };
                      });
                      return (
                        <>
                          <div className="flex items-center justify-end mb-2">
                            <span className="text-xs text-gray-500">Last {momentumData.length} matches</span>
                          </div>
                          <div className="h-64">
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart data={momentumData} margin={{ top: 10, right: 5, left: -25, bottom: 50 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} vertical={false} />
                                <XAxis
                                  dataKey="uniqueKey"
                                  tick={(props: any) => {
                                    const { x, y, payload } = props;
                                    const name = (payload.value as string).replace(/_\d+$/, '');
                                    const isMobile = window.innerWidth < 640;
                                    const fs = isMobile ? 8 : 10;
                                    return (
                                      <text x={x} y={y + 8} textAnchor="end" fill="#6b7280" fontSize={fs} transform={`rotate(-40, ${x}, ${y + 8})`}>
                                        {name}
                                      </text>
                                    );
                                  }}
                                  axisLine={{ stroke: '#374151' }}
                                  tickLine={false}
                                  interval={0}
                                />
                                <YAxis
                                  tick={{ fill: chartAxisFill, fontSize: 11 }}
                                  axisLine={false}
                                  tickLine={false}
                                  allowDecimals={false}
                                />
                                <ReferenceLine y={0} stroke={isDarkMode ? '#374151' : '#d1d5db'} strokeWidth={1.5} />
                                <RechartsTooltip
                                  contentStyle={{ ...chartTooltipStyle, borderRadius: '12px', padding: '10px 14px', maxWidth: '220px' }}
                                  labelStyle={{ color: '#fff', fontWeight: 600, marginBottom: 4 }}
                                  content={({ active, payload }: any) => {
                                    if (!active || !payload?.[0]) return null;
                                    const d = payload[0].payload;
                                    const resultColor = d.result === 'W' ? '#34d399' : d.result === 'L' ? '#fb7185' : '#9ca3af';
                                    const resultText = d.result === 'W' ? 'Win' : d.result === 'L' ? 'Loss' : 'Draw';
                                    return (
                                      <div style={{ backgroundColor: '#1a1a2e', border: '1px solid #374151', borderRadius: '12px', padding: '10px 14px' }}>
                                        <div style={{ color: '#fff', fontWeight: 600, marginBottom: 4 }}>{d.opponent}</div>
                                        <div style={{ color: resultColor, fontWeight: 600, fontSize: 14 }}>{d.score} ({resultText})</div>
                                        <div style={{ color: getCompetitionTheme(d.competition).accent, fontSize: 11, marginTop: 4, whiteSpace: 'normal', wordBreak: 'break-word' }}>{d.competition}</div>
                                        {d.match_date && <div style={{ color: '#6b7280', fontSize: 10, marginTop: 2 }}>{new Date(d.match_date + 'T00:00:00').toLocaleDateString('en-GB')}</div>}
                                      </div>
                                    );
                                  }}
                                  cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                                />
                                <Bar dataKey="diff" radius={[4, 4, 0, 0]} maxBarSize={40} cursor="pointer" onClick={(data: any) => { if (data?.id) setViewingMatchId(data.id); }}>
                                  {momentumData.map((entry, index) => (
                                    <Cell
                                      key={index}
                                      fill={entry.result === 'W' ? '#34d399' : entry.result === 'L' ? '#fb7185' : '#6b7280'}
                                      fillOpacity={0.85}
                                    />
                                  ))}
                                </Bar>
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                          <div className="flex items-center justify-center gap-4 mt-2">
                            <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-emerald-400" /><span className="text-xs text-gray-500">Win</span></div>
                            <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-gray-500" /><span className="text-xs text-gray-500">Draw</span></div>
                            <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-rose-400" /><span className="text-xs text-gray-500">Loss</span></div>
                          </div>
                        </>
                      );
                    })() : (() => {
                      const recentMatches = [...matches].slice(-10);
                      const abbreviateOpponent = (name: string): string => {
                        if (name.length <= 14) return name;
                        const words = name.split(/\s+/);
                        if (words.length >= 2) {
                          return words[0].charAt(0).toUpperCase() + '. ' + words.slice(1).join(' ');
                        }
                        return name;
                      };
                      const formData = recentMatches.map((m, i) => {
                        const result = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                        const points = result === 'W' ? 1 : result === 'D' ? 0 : -1;
                        return { name: abbreviateOpponent(m.opponent), fullName: m.opponent, result, points, cumPoints: 0, gf: m.goals_for, ga: m.goals_against, idx: i };
                      });
                      let cum = 0;
                      formData.forEach(d => { cum += d.points; d.cumPoints = cum; });
                      const formString = formData.map(d => d.result).join('');
                      return (
                        <>
                          <div className="flex gap-1.5 sm:gap-2 mb-4 justify-center flex-wrap">
                            {formData.map((d, i) => (
                              <div key={i} className="text-center min-w-[60px] sm:min-w-[72px]" title={`${d.fullName} ${d.gf}-${d.ga}`}>
                                <div className={cn(
                                  "w-7 h-7 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-xs sm:text-sm font-bold border mx-auto",
                                  d.result === 'W' ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400' :
                                  d.result === 'L' ? 'bg-rose-500/20 border-rose-500/40 text-rose-400' :
                                  'bg-gray-600/20 border-gray-500/40 text-gray-400'
                                )}>
                                  {d.result}
                                </div>
                                <div className="text-[8px] text-gray-500 mt-1 truncate">{d.name}</div>
                                <div className="text-[8px] text-gray-600">{d.gf}-{d.ga}</div>
                              </div>
                            ))}
                          </div>
                          <div className="h-32">
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart data={formData} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                                <XAxis dataKey="name" tick={{ fill: chartAxisFill, fontSize: 9 }} tickLine={false} axisLine={false} />
                                <YAxis tick={{ fill: chartAxisFill, fontSize: 10 }} tickLine={false} axisLine={false} />
                                <RechartsTooltip contentStyle={chartTooltipStyle} formatter={(value: number) => [value > 0 ? `+${value}` : value, 'Form']} />
                                <ReferenceLine y={0} stroke={chartAxisFill} strokeDasharray="3 3" />
                                <Line type="monotone" dataKey="cumPoints" stroke={theme.primary} strokeWidth={2.5} name="Form">
                                  {formData.map((d, i) => (
                                    <Cell key={i} fill={d.cumPoints > 0 ? '#34d399' : d.cumPoints < 0 ? '#fb7185' : '#6b7280'} />
                                  ))}
                                </Line>
                              </LineChart>
                            </ResponsiveContainer>
                          </div>
                          <div className="text-center mt-2">
                            <span className="text-xs text-gray-500">Form: </span>
                            <span className="text-sm font-mono font-bold tracking-wider">
                              {formString.split('').map((c, i) => (
                                <span key={i} className={c === 'W' ? 'text-emerald-400' : c === 'L' ? 'text-rose-400' : 'text-gray-400'}>{c}</span>
                              ))}
                            </span>
                            <span className="text-xs text-gray-500 ml-2">
                              ({formData.filter(d => d.result === 'W').length}W {formData.filter(d => d.result === 'D').length}D {formData.filter(d => d.result === 'L').length}L)
                            </span>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              );
            })()}

            {/* Option 2: Half-Season Comparison */}
            {matches.length >= 6 && (() => {
              // Only show after mid-January - need at least one match dated Jan 15 or later (through July)
              const hasPostMidSeasonData = matches.some(m => {
                if (!m.match_date) return false;
                const dt = new Date(m.match_date);
                if (isNaN(dt.getTime())) return false;
                const month = dt.getMonth(); // 0 = Jan
                const day = dt.getDate();
                if (month >= 1 && month <= 6) return true; // Feb-Jul
                if (month === 0 && day >= 15) return true; // Jan 15+
                return false;
              });
              if (!hasPostMidSeasonData) return null;
              const half = Math.ceil(matches.length / 2);
              const firstHalf = matches.slice(0, half);
              const secondHalf = matches.slice(half);
              const calcHalf = (ms: Match[]) => {
                const w = ms.filter(m => m.goals_for > m.goals_against).length;
                const d = ms.filter(m => m.goals_for === m.goals_against).length;
                const l = ms.filter(m => m.goals_for < m.goals_against).length;
                const gf = ms.reduce((a, m) => a + m.goals_for, 0);
                const ga = ms.reduce((a, m) => a + m.goals_against, 0);
                const poss = ms.filter(m => m.possession > 0);
                const avgPoss = poss.length > 0 ? poss.reduce((a, m) => a + m.possession, 0) / poss.length : 0;
                const xgs = ms.filter(m => m.xg > 0);
                const avgXg = xgs.length > 0 ? xgs.reduce((a, m) => a + m.xg, 0) / xgs.length : 0;
                return { matches: ms.length, w, d, l, gf, ga, winRate: ms.length > 0 ? (w / ms.length * 100) : 0, avgGF: ms.length > 0 ? gf / ms.length : 0, avgGA: ms.length > 0 ? ga / ms.length : 0, avgPoss, avgXg };
              };
              const h1 = calcHalf(firstHalf);
              const h2 = calcHalf(secondHalf);
              const compare = (v1: number, v2: number, higherBetter = true) => {
                const diff = v2 - v1;
                if (Math.abs(diff) < 0.01) return <span className="text-gray-500">Tie</span>;
                const improved = higherBetter ? diff > 0 : diff < 0;
                return <span className={improved ? 'text-emerald-400' : 'text-rose-400'}>{improved ? '▲' : '▼'} {Math.abs(diff).toFixed(1)}</span>;
              };
              return (
                <div id="section-half-season" style={sectionStyle('section-half-season')} className="bg-[#12121c] rounded-2xl border border-gray-800 p-3 sm:p-5 shadow-lg shadow-black/30">
                  <h2 className="text-lg font-bold mb-2 flex items-center gap-2 text-white">
                    <BarChart3 className="w-5 h-5" style={{ color: theme.primary }} />
                    Half-Season Comparison
                  </h2>
                  <p className="text-xs text-gray-500 mb-4">
                    Compares your performance between the first and second halves of the season. All {matches.length} matches are split evenly — 1st half ({h1.matches} matches) vs 2nd half ({h2.matches} matches). The ▲/▼ trend column shows if you improved or declined. Green = improvement, Red = decline.
                  </p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-gray-500 text-xs uppercase tracking-wider border-b border-gray-800">
                          <th className="text-left py-2 pr-4">Metric</th>
                          <th className="text-center py-2 px-3">1st Half ({h1.matches})</th>
                          <th className="text-center py-2 px-3">2nd Half ({h2.matches})</th>
                          <th className="text-center py-2 px-3">Trend</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-800/50">
                        {[
                          { label: 'Win Rate', v1: h1.winRate, v2: h2.winRate, fmt: (v: number) => `${v.toFixed(0)}%`, higherBetter: true, drillKey: 'result' },
                          { label: 'Goals/Match', v1: h1.avgGF, v2: h2.avgGF, fmt: (v: number) => v.toFixed(1), higherBetter: true, drillKey: 'goals_for' },
                          { label: 'Conceded/Match', v1: h1.avgGA, v2: h2.avgGA, fmt: (v: number) => v.toFixed(1), higherBetter: false, drillKey: 'goals_against' },
                          { label: 'Avg Possession', v1: h1.avgPoss, v2: h2.avgPoss, fmt: (v: number) => `${v.toFixed(1)}%`, higherBetter: true, drillKey: 'possession' },
                          { label: 'Avg xG', v1: h1.avgXg, v2: h2.avgXg, fmt: (v: number) => v.toFixed(2), higherBetter: true, drillKey: 'xg' },
                        ].filter(r => r.v1 > 0 || r.v2 > 0).map(row => (
                          <tr key={row.label} className="cursor-pointer hover:bg-gray-800/30 transition-colors" onClick={() => setStatDrillDown({ title: row.label, key: row.drillKey })}>
                            <td className="text-gray-300 py-2 pr-4 font-medium">{row.label}</td>
                            <td className="text-center text-white font-bold py-2">{row.fmt(row.v1)}</td>
                            <td className="text-center text-white font-bold py-2">{row.fmt(row.v2)}</td>
                            <td className="text-center py-2 text-xs font-bold">{compare(row.v1, row.v2, row.higherBetter)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* Option 3: Performance by Month Heatmap */}
            {matches.length > 0 && matches.some(m => m.match_date) && (() => {
              const monthMap: Record<string, { w: number; d: number; l: number; gf: number; ga: number; total: number }> = {};
              matches.filter(m => m.match_date).forEach(m => {
                const month = m.match_date.substring(0, 7); // YYYY-MM
                if (!monthMap[month]) monthMap[month] = { w: 0, d: 0, l: 0, gf: 0, ga: 0, total: 0 };
                monthMap[month].total++;
                monthMap[month].gf += m.goals_for;
                monthMap[month].ga += m.goals_against;
                if (m.goals_for > m.goals_against) monthMap[month].w++;
                else if (m.goals_for === m.goals_against) monthMap[month].d++;
                else monthMap[month].l++;
              });
              const monthData = Object.entries(monthMap)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([month, data]) => ({
                  rawMonth: month,
                  month: new Date(month + '-01').toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
                  ...data,
                  winRate: data.total > 0 ? (data.w / data.total * 100) : 0,
                  avgGF: data.total > 0 ? data.gf / data.total : 0,
                }));
              return (
                <div id="section-perf-month" style={sectionStyle('section-perf-month')} className="bg-[#12121c] rounded-2xl border border-gray-800 p-3 sm:p-5 shadow-lg shadow-black/30">
                  <h2 className="text-lg font-bold mb-4 flex items-center gap-2 text-white">
                    <Calendar className="w-5 h-5" style={{ color: theme.primary }} />
                    Performance by Month
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                    {monthData.map(m => {
                      const intensity = m.winRate / 100;
                      return (
                        <div key={m.month} className="rounded-lg p-3 text-center border border-gray-800/30 cursor-pointer hover:border-gray-600 transition-colors" style={{
                          backgroundColor: `rgba(${Math.round(16 + (52 - 16) * intensity)}, ${Math.round(185 * intensity)}, ${Math.round(129 * intensity)}, ${0.1 + intensity * 0.25})`
                        }} onClick={() => { setSummaryMonth(m.rawMonth); setSummaryStartMonth(''); setSummaryEndMonth(''); setShowMonthlySummary(true); }}>
                          <div className="text-[10px] text-gray-400 font-semibold uppercase">{m.month}</div>
                          <div className="text-lg font-bold text-white">{m.winRate.toFixed(0)}%</div>
                          <div className="text-[9px] text-gray-500">{m.w}W {m.d}D {m.l}L</div>
                          <div className="text-[9px] text-gray-600">{m.gf}:{m.ga} ({m.total} games)</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Option 4: Home vs Away Analysis */}
            {matches.length > 0 && (() => {
              const homeMatches = matches.filter(m => (m.venue || 'home') === 'home');
              const awayMatches = matches.filter(m => m.venue === 'away');
              if (homeMatches.length === 0 && awayMatches.length === 0) return null;
              const calcVenue = (ms: Match[]) => {
                const w = ms.filter(m => m.goals_for > m.goals_against).length;
                const d = ms.filter(m => m.goals_for === m.goals_against).length;
                const l = ms.filter(m => m.goals_for < m.goals_against).length;
                const gf = ms.reduce((a, m) => a + m.goals_for, 0);
                const ga = ms.reduce((a, m) => a + m.goals_against, 0);
                const cs = ms.filter(m => m.goals_against === 0).length;
                const poss = ms.filter(m => m.possession > 0);
                const avgPoss = poss.length > 0 ? poss.reduce((a, m) => a + m.possession, 0) / poss.length : 0;
                return { total: ms.length, w, d, l, gf, ga, cs, winRate: ms.length > 0 ? (w / ms.length * 100) : 0, avgGF: ms.length > 0 ? gf / ms.length : 0, avgGA: ms.length > 0 ? ga / ms.length : 0, avgPoss };
              };
              const home = calcVenue(homeMatches);
              const away = calcVenue(awayMatches);
              return (
                <div id="section-home-away" style={sectionStyle('section-home-away')} className="bg-[#12121c] rounded-2xl border border-gray-800 p-3 sm:p-5 shadow-lg shadow-black/30">
                  <h2 className="text-lg font-bold mb-4 flex items-center gap-2 text-white">
                    <MapPin className="w-5 h-5" style={{ color: theme.primary }} />
                    Home vs Away
                  </h2>
                  <p className="text-[10px] text-gray-500 mb-3">Tap any stat to see the matches it came from.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    {[
                      { label: 'Home', venue: 'home' as const, icon: <Home className="w-4 h-4" />, data: home, color: 'emerald' },
                      { label: 'Away', venue: 'away' as const, icon: <Plane className="w-4 h-4" />, data: away, color: 'blue' },
                    ].map(v => (
                      <div key={v.label} className="bg-[#0a0a15] rounded-xl p-3 sm:p-4 border border-gray-800/30">
                        <div className="flex items-center gap-2 mb-2 sm:mb-3">
                          <span className={`text-${v.color}-400`}>{v.icon}</span>
                          <span className="text-sm font-bold text-white">{v.label}</span>
                          <span className="text-xs text-gray-500 ml-auto">{v.data.total} games</span>
                        </div>
                        <div className="text-xl sm:text-2xl font-bold text-white mb-1 cursor-pointer hover:text-emerald-400 transition-colors" onClick={() => setStatDrillDown({ title: `${v.label} — Results`, key: 'result', venue: v.venue })}>{v.data.winRate.toFixed(0)}%<span className="text-xs text-gray-500 ml-1">win rate</span></div>
                        <div className="text-xs text-gray-400 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="cursor-pointer hover:text-emerald-400 transition-colors" onClick={() => setStatDrillDown({ title: `${v.label} — Wins`, key: 'result', venue: v.venue, resultFilter: 'W' })}>{v.data.w}W</span>
                            <span className="cursor-pointer hover:text-amber-400 transition-colors" onClick={() => setStatDrillDown({ title: `${v.label} — Draws`, key: 'result', venue: v.venue, resultFilter: 'D' })}>{v.data.d}D</span>
                            <span className="cursor-pointer hover:text-rose-400 transition-colors" onClick={() => setStatDrillDown({ title: `${v.label} — Losses`, key: 'result', venue: v.venue, resultFilter: 'L' })}>{v.data.l}L</span>
                          </div>
                          <div className="cursor-pointer hover:text-emerald-400 transition-colors" onClick={() => setStatDrillDown({ title: `${v.label} — Goals For`, key: 'goals_for', venue: v.venue })}>Goals: {v.data.gf}:{v.data.ga} ({v.data.avgGF.toFixed(1)} avg)</div>
                          <div className="cursor-pointer hover:text-emerald-400 transition-colors" onClick={() => setStatDrillDown({ title: `${v.label} — Clean Sheets`, key: 'goals_against', venue: v.venue })}>Clean Sheets: {v.data.cs}</div>
                          {v.data.avgPoss > 0 && <div className="cursor-pointer hover:text-emerald-400 transition-colors" onClick={() => setStatDrillDown({ title: `${v.label} — Possession`, key: 'possession', venue: v.venue })}>Possession: {v.data.avgPoss.toFixed(1)}%</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Detailed Home/Away Stats */}
            {matches.length > 0 && (() => {
              const homeMatches = matches.filter(m => (m.venue || 'home') === 'home');
              const awayMatches = matches.filter(m => m.venue === 'away');
              if (homeMatches.length === 0 && awayMatches.length === 0) return null;

              const calcVenueStats = (vMatches: Match[]) => {
                const wins = vMatches.filter(m => m.goals_for > m.goals_against).length;
                const draws = vMatches.filter(m => m.goals_for === m.goals_against).length;
                const losses = vMatches.filter(m => m.goals_for < m.goals_against).length;
                const goalsFor = vMatches.reduce((s, m) => s + m.goals_for, 0);
                const goalsAgainst = vMatches.reduce((s, m) => s + m.goals_against, 0);
                const cleanSheets = vMatches.filter(m => m.goals_against === 0).length;
                const avgPossession = vMatches.length > 0 ? vMatches.reduce((s, m) => s + m.possession, 0) / vMatches.length : 0;
                const avgXg = vMatches.length > 0 ? vMatches.reduce((s, m) => s + m.xg, 0) / vMatches.length : 0;
                const totalShots = vMatches.reduce((s, m) => s + (m.total_shots || 0), 0);
                const totalShotsOnTarget = vMatches.reduce((s, m) => s + (m.shots_on_target || 0), 0);
                const avgPassAccuracy = vMatches.length > 0 ? vMatches.reduce((s, m) => s + (m.pass_accuracy || 0), 0) / vMatches.length : 0;
                const avgCorners = vMatches.length > 0 ? vMatches.reduce((s, m) => s + (m.corners || 0), 0) / vMatches.length : 0;
                const avgFouls = vMatches.length > 0 ? vMatches.reduce((s, m) => s + (m.fouls || 0), 0) / vMatches.length : 0;
                // Fortress/unbeaten streak (consecutive matches without a loss)
                let bestUnbeaten = 0, currUnbeaten = 0;
                vMatches.forEach(m => {
                  if (m.goals_for >= m.goals_against) { currUnbeaten++; bestUnbeaten = Math.max(bestUnbeaten, currUnbeaten); }
                  else currUnbeaten = 0;
                });
                // Best win (biggest goal difference)
                let bestWin: Match | null = null;
                vMatches.forEach(m => {
                  if (m.goals_for > m.goals_against) {
                    if (!bestWin || (m.goals_for - m.goals_against) > (bestWin.goals_for - bestWin.goals_against)) bestWin = m;
                  }
                });
                // Most beaten opponent (by wins)
                const oppWins: Record<string, number> = {};
                vMatches.filter(m => m.goals_for > m.goals_against).forEach(m => { oppWins[m.opponent] = (oppWins[m.opponent] || 0) + 1; });
                const mostBeaten = Object.entries(oppWins).sort((a, b) => b[1] - a[1])[0] || null;
                return { played: vMatches.length, wins, draws, losses, goalsFor, goalsAgainst, cleanSheets, avgPossession, avgXg, totalShots, totalShotsOnTarget, avgPassAccuracy, avgCorners, avgFouls, fortressStreak: bestUnbeaten, currentUnbeaten: currUnbeaten, bestWin, mostBeaten: mostBeaten ? { name: mostBeaten[0], wins: mostBeaten[1] } : null };
              };

              const getTopPlayer = (vMatches: Match[]) => {
                const pMap = new Map<string, { name: string; goals: number; assists: number }>();
                vMatches.forEach(m => {
                  if (!m.player_stats) return;
                  m.player_stats.forEach(ps => {
                    const existing = pMap.get(ps.name) || { name: ps.name, goals: 0, assists: 0 };
                    existing.goals += ps.goals;
                    existing.assists += ps.assists;
                    pMap.set(ps.name, existing);
                  });
                });
                const players = Array.from(pMap.values());
                if (players.length === 0) return null;
                return players.sort((a, b) => (b.goals + b.assists) - (a.goals + a.assists))[0];
              };

              const homeStats = calcVenueStats(homeMatches);
              const awayStats = calcVenueStats(awayMatches);

              const VenueBlock = ({ venueType, label, icon: Icon, stats, vMatches, color, bgColor, borderColor }: { venueType: 'home' | 'away'; label: string; icon: any; stats: ReturnType<typeof calcVenueStats>; vMatches: Match[]; color: string; bgColor: string; borderColor: string }) => {
                const isExpanded = expandedVenue === venueType;
                const activeFilter = isExpanded ? venueResultFilter : null;
                const topPlayer = getTopPlayer(vMatches);
                return (
                  <div className={`bg-[#12121c] rounded-2xl border ${borderColor} overflow-hidden shadow-lg shadow-black/30`}>
                    <div
                      className={`px-4 py-2.5 border-b border-gray-800 flex items-center gap-2 ${bgColor} cursor-pointer hover:brightness-110 transition-all`}
                      onClick={() => { setExpandedVenue(isExpanded ? null : venueType); setVenueResultFilter(null); }}
                    >
                      <Icon className={`w-4 h-4 ${color}`} />
                      <h3 className={`text-sm font-bold ${color}`}>{label}</h3>
                      <span className="text-xs text-gray-500 bg-gray-800/80 px-2 py-0.5 rounded-full ml-auto">{stats.played} matches</span>
                      {isExpanded ? <ChevronUp className="w-4 h-4 text-gray-500" /> : <ChevronDown className="w-4 h-4 text-gray-500" />}
                    </div>
                    <div className="p-3">
                      {stats.played === 0 ? (
                        <div className="text-center text-gray-500 py-4 text-sm">No matches</div>
                      ) : (
                        <>
                          <div className="grid grid-cols-3 gap-2 mb-3">
                            <div
                              className={cn("bg-emerald-500/10 rounded-lg p-2 text-center border cursor-pointer transition-all hover:brightness-125", activeFilter === 'W' ? 'border-emerald-400 ring-1 ring-emerald-400/50' : 'border-emerald-500/15')}
                              onClick={() => { if (!isExpanded) setExpandedVenue(venueType); setVenueResultFilter(activeFilter === 'W' ? null : 'W'); }}
                            >
                              <div className="text-[10px] text-emerald-500 uppercase tracking-wider">Wins</div>
                              <div className="text-xl font-bold text-emerald-400">{stats.wins}</div>
                            </div>
                            <div
                              className={cn("bg-gray-500/10 rounded-lg p-2 text-center border cursor-pointer transition-all hover:brightness-125", activeFilter === 'D' ? 'border-gray-400 ring-1 ring-gray-400/50' : 'border-gray-600/15')}
                              onClick={() => { if (!isExpanded) setExpandedVenue(venueType); setVenueResultFilter(activeFilter === 'D' ? null : 'D'); }}
                            >
                              <div className="text-[10px] text-gray-400 uppercase tracking-wider">Draws</div>
                              <div className="text-xl font-bold text-gray-300">{stats.draws}</div>
                            </div>
                            <div
                              className={cn("bg-rose-500/10 rounded-lg p-2 text-center border cursor-pointer transition-all hover:brightness-125", activeFilter === 'L' ? 'border-rose-400 ring-1 ring-rose-400/50' : 'border-rose-500/15')}
                              onClick={() => { if (!isExpanded) setExpandedVenue(venueType); setVenueResultFilter(activeFilter === 'L' ? null : 'L'); }}
                            >
                              <div className="text-[10px] text-rose-500 uppercase tracking-wider">Losses</div>
                              <div className="text-xl font-bold text-rose-400">{stats.losses}</div>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 mb-3">
                            <div className="bg-[#0f0f1a] rounded-lg p-2 text-center border border-gray-800/50">
                              <div className="text-[10px] text-gray-500 uppercase tracking-wider">Scored</div>
                              <div className="text-lg font-bold text-white">{stats.goalsFor}</div>
                              <div className="text-[10px] text-gray-600">{(stats.goalsFor / stats.played).toFixed(2)}/match</div>
                            </div>
                            <div className="bg-[#0f0f1a] rounded-lg p-2 text-center border border-gray-800/50">
                              <div className="text-[10px] text-gray-500 uppercase tracking-wider">Conceded</div>
                              <div className="text-lg font-bold text-white">{stats.goalsAgainst}</div>
                              <div className="text-[10px] text-gray-600">{(stats.goalsAgainst / stats.played).toFixed(2)}/match</div>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {[
                              { label: 'Clean Sheets', value: stats.cleanSheets },
                              { label: 'Avg Possession', value: `${stats.avgPossession.toFixed(1)}%` },
                              { label: 'Avg xG', value: stats.avgXg.toFixed(2) },
                              { label: 'Win Rate', value: `${((stats.wins / stats.played) * 100).toFixed(0)}%` },
                            ].map(s => (
                              <div key={s.label} className="bg-[#0f0f1a] rounded-lg p-2 text-center border border-gray-800/50">
                                <div className="text-[9px] text-gray-500 uppercase tracking-wider">{s.label}</div>
                                <div className="text-sm font-bold text-white">{s.value}</div>
                              </div>
                            ))}
                          </div>

                          {/* Venue Highlights */}
                          {stats.played > 0 && (
                            <div className="flex flex-wrap gap-2 mt-3">
                              {stats.fortressStreak > 1 && (
                                <div className={`rounded-lg px-3 py-1.5 border ${venueType === 'home' ? 'border-emerald-800/30 bg-emerald-500/10' : 'border-blue-800/30 bg-blue-500/10'}`}>
                                  <span className="text-[9px] text-gray-400 uppercase">{venueType === 'home' ? 'Fortress' : 'Unbeaten Away'} </span>
                                  <span className={`text-xs font-bold ${venueType === 'home' ? 'text-emerald-400' : 'text-blue-400'}`}>{stats.fortressStreak} matches</span>
                                  {stats.currentUnbeaten >= stats.fortressStreak && stats.currentUnbeaten > 1 && <span className="text-[9px] text-amber-400 ml-1">(active!)</span>}
                                </div>
                              )}
                              {stats.bestWin && (
                                <div className="rounded-lg px-3 py-1.5 border border-amber-800/30 bg-amber-500/10">
                                  <span className="text-[9px] text-gray-400 uppercase">Best Win </span>
                                  <span className="text-xs font-bold text-amber-400">{stats.bestWin.goals_for}-{stats.bestWin.goals_against}</span>
                                  <span className="text-[9px] text-gray-500 ml-1">vs {stats.bestWin.opponent}</span>
                                </div>
                              )}
                              {stats.mostBeaten && stats.mostBeaten.wins >= 2 && (
                                <div className="rounded-lg px-3 py-1.5 border border-gray-700/50 bg-gray-800/30">
                                  <span className="text-[9px] text-gray-400 uppercase">Most Beaten </span>
                                  <span className="text-xs font-bold text-white">{stats.mostBeaten.name}</span>
                                  <span className="text-[9px] text-gray-500 ml-1">({stats.mostBeaten.wins}W)</span>
                                </div>
                              )}
                            </div>
                          )}

                          {isExpanded && (
                            <div className="mt-4 space-y-4">
                              {topPlayer && (
                                <div className={`rounded-lg p-3 border ${venueType === 'home' ? 'border-emerald-800/30 bg-emerald-500/5' : 'border-blue-800/30 bg-blue-500/5'}`}>
                                  <div className="text-[10px] text-gray-400 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                                    <Star className="w-3 h-3" /> Top Performer
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-sm font-bold text-white">{topPlayer.name}</span>
                                    <div className="flex gap-3 text-xs">
                                      <span className="text-emerald-400">{topPlayer.goals} goals</span>
                                      <span className="text-blue-400">{topPlayer.assists} assists</span>
                                    </div>
                                  </div>
                                </div>
                              )}

                              <div>
                                <p className="text-[10px] text-gray-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                                  <Activity className="w-3 h-3" /> Advanced Stats
                                </p>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                  {[
                                    { label: 'Shots/Match', value: (stats.totalShots / stats.played).toFixed(1) },
                                    { label: 'On Target/Match', value: (stats.totalShotsOnTarget / stats.played).toFixed(1) },
                                    { label: 'Pass Accuracy', value: `${stats.avgPassAccuracy.toFixed(1)}%` },
                                    { label: 'Avg Corners', value: stats.avgCorners.toFixed(1) },
                                    { label: 'Avg Fouls', value: stats.avgFouls.toFixed(1) },
                                    { label: 'Goal Diff', value: `${stats.goalsFor - stats.goalsAgainst > 0 ? '+' : ''}${stats.goalsFor - stats.goalsAgainst}` },
                                  ].map(s => (
                                    <div key={s.label} className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                                      <div className="text-[9px] text-gray-500 uppercase tracking-wider">{s.label}</div>
                                      <div className="text-sm font-bold text-white">{s.value}</div>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              <div>
                                <p className="text-[10px] text-gray-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                                  <Calendar className="w-3 h-3" /> Match Results
                                  {activeFilter && <span className="text-[9px] ml-1 px-1.5 py-0.5 rounded-full bg-gray-800 text-gray-400">
                                    {activeFilter === 'W' ? 'Wins' : activeFilter === 'D' ? 'Draws' : 'Losses'}
                                  </span>}
                                </p>
                                <div className="divide-y divide-gray-800/50 rounded-lg border border-gray-800/30 overflow-hidden max-h-60 overflow-y-auto">
                                  {vMatches.slice().reverse().filter(m => {
                                    if (!activeFilter) return true;
                                    const r = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                                    return r === activeFilter;
                                  }).map(m => {
                                    const r = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                                    const rColor = r === 'W' ? 'text-emerald-400 bg-emerald-500/15' : r === 'L' ? 'text-rose-400 bg-rose-500/15' : 'text-gray-400 bg-gray-700/50';
                                    return (
                                      <div key={m.id} className="px-3 py-2 flex items-center gap-2 bg-[#0a0a15] hover:bg-[#0f0f1a] cursor-pointer transition-colors" onClick={() => setViewingMatchId(m.id)}>
                                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${rColor}`}>{r}</span>
                                        <span className="text-xs text-gray-500 w-16 flex-shrink-0">
                                          {m.match_date ? new Date(m.match_date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' }) : '—'}
                                        </span>
                                        <span className="text-xs font-bold flex-shrink-0" style={{ color: theme.primary }}>{m.goals_for}–{m.goals_against}</span>
                                        <span className="text-xs text-gray-300 truncate hover:text-white hover:underline cursor-pointer" onClick={(e) => { e.stopPropagation(); fetchOpponentH2H(m.opponent); }}>{m.opponent}</span>
                                        <span className={cn("text-[10px] ml-auto flex-shrink-0 hidden sm:block", getCompetitionTheme(m.competition).color)}>{m.competition}</span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              };

              return (
                <div id="section-home-away-detail" style={sectionStyle('section-home-away-detail')} className="grid grid-cols-1 md:grid-cols-2 gap-4" onClick={(e) => e.stopPropagation()}>
                  <VenueBlock venueType="home" label="Home Games" icon={Home} stats={homeStats} vMatches={homeMatches} color="text-emerald-400" bgColor="bg-emerald-500/5" borderColor="border-emerald-800/30" />
                  <VenueBlock venueType="away" label="Away Games" icon={Plane} stats={awayStats} vMatches={awayMatches} color="text-blue-400" bgColor="bg-blue-500/5" borderColor="border-blue-800/30" />
                </div>
              );
            })()}

            {/* Option 5: Dominance Index */}
            {matches.length > 0 && matches.some(m => m.possession > 0) && (() => {
              const abbreviateOpp = (name: string): string => {
                if (name.length <= 14) return name;
                const words = name.split(/\s+/);
                if (words.length >= 2) return words[0].charAt(0).toUpperCase() + '. ' + words.slice(1).join(' ');
                return name;
              };
              const domMatches = matches.filter(m => m.possession > 0).map(m => {
                const dom = calcMatchDominance(m);
                return {
                  id: m.id,
                  opponent: abbreviateOpp(m.opponent),
                  fullOpponent: m.opponent,
                  dominance: Number(dom.score.toFixed(1)),
                  breakdown: dom.breakdown,
                  result: m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D',
                  gf: m.goals_for, ga: m.goals_against,
                  competition: m.competition,
                  match_date: m.match_date,
                };
              });
              const avgDom = domMatches.length > 0 ? domMatches.reduce((a, d) => a + d.dominance, 0) / domMatches.length : 0;
              const bestMatch = domMatches.length > 0 ? domMatches.reduce((best, d) => d.dominance > best.dominance ? d : best) : null;
              const last10 = domMatches.slice(-10);
              return (
                <div id="section-dominance" style={sectionStyle('section-dominance')} className="bg-[#12121c] rounded-2xl border border-gray-800 p-3 sm:p-5 shadow-lg shadow-black/30">
                  <h2 className="text-lg font-bold mb-3 flex items-center gap-2 text-white">
                    <Crown className="w-5 h-5" style={{ color: theme.primary }} />
                    Dominance Index
                  </h2>
                  <p className="text-xs text-gray-400 mb-2">Composite score (0–100) measuring how dominant you were in each match.</p>
                  <div className="bg-gray-800/30 rounded-lg p-2 mb-4">
                    <p className="text-[10px] text-gray-300 leading-relaxed">
                      Based on: <span className="text-white font-medium">Possession</span> (25%), <span className="text-white font-medium">xG</span> (25%), <span className="text-white font-medium">Pass Accuracy</span> (20%), <span className="text-white font-medium">Total Shots</span> (15%), <span className="text-white font-medium">Clear Cut Chances</span> (15%).
                      Higher = more dominant. <span className="text-emerald-400">Green</span> = Win, <span className="text-rose-400">Red</span> = Loss, <span className="text-gray-400">Gray</span> = Draw.
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-3 sm:gap-4 mb-4">
                    <div className="text-center">
                      <div className={cn("text-2xl sm:text-3xl font-bold", avgDom > 60 ? 'text-emerald-400' : avgDom >= 55 ? 'text-amber-400' : 'text-rose-400')}>{avgDom.toFixed(1)}</div>
                      <div className="text-[9px] sm:text-[10px] text-gray-400 uppercase">Season Average</div>
                    </div>
                    <div className="h-10 sm:h-12 w-px bg-gray-700" />
                    <div className="text-center">
                      <div className="text-2xl sm:text-3xl font-bold text-emerald-400">{bestMatch ? bestMatch.dominance.toFixed(1) : '-'}</div>
                      <div className="text-[9px] sm:text-[10px] text-gray-400 uppercase">Best</div>
                      {bestMatch && <div className="text-[9px] text-gray-400">vs {bestMatch.fullOpponent}</div>}
                    </div>
                    <div className="h-10 sm:h-12 w-px bg-gray-700" />
                    <div className="text-center">
                      <div className="text-2xl sm:text-3xl font-bold text-white">{domMatches.length}</div>
                      <div className="text-[9px] sm:text-[10px] text-gray-400 uppercase">Matches</div>
                    </div>
                  </div>
                  {last10.length > 0 && (
                    <div className="h-36 sm:h-40">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={last10} margin={{ top: 5, right: 5, left: -25, bottom: 30 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                          <XAxis dataKey="opponent" tick={{ fill: '#d1d5db', fontSize: 8 }} tickLine={false} axisLine={false} interval={0} angle={-30} textAnchor="end" />
                          <YAxis tick={{ fill: '#9ca3af', fontSize: 10 }} tickLine={false} axisLine={false} domain={[0, 100]} />
                          <RechartsTooltip
                            contentStyle={{ ...chartTooltipStyle, fontSize: 12 }}
                            content={({ active, payload }: any) => {
                              if (!active || !payload?.[0]) return null;
                              const d = payload[0].payload;
                              const domColor = d.dominance > 60 ? '#34d399' : d.dominance >= 55 ? '#fbbf24' : '#fb7185';
                              return (
                                <div className="bg-[#1a1a2e] border border-gray-700 rounded-lg p-2 text-xs">
                                  <div className="font-bold text-white text-sm">{d.fullOpponent}</div>
                                  <div className="text-gray-300">{d.result} {d.gf}-{d.ga} · {d.competition}</div>
                                  <div className="font-bold text-sm mt-1" style={{ color: domColor }}>Dominance: {d.dominance}</div>
                                </div>
                              );
                            }}
                          />
                          <ReferenceLine y={avgDom} stroke={theme.primary} strokeDasharray="3 3" label={{ value: `Avg ${avgDom.toFixed(1)}`, position: 'right', fill: '#d1d5db', fontSize: 9 }} />
                          <Bar dataKey="dominance" radius={[4, 4, 0, 0]} name="Dominance">
                            {last10.map((d, i) => (
                              <Cell key={i} fill={d.result === 'W' ? '#34d399' : d.result === 'L' ? '#fb7185' : '#6b7280'} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                  {/* Clickable match list - top 5 by dominance, expandable */}
                  {(() => {
                    const sorted = [...domMatches].sort((a, b) => b.dominance - a.dominance);
                    const top5 = sorted.slice(0, 5);
                    const rest = sorted.slice(5);
                    const DomMatchRow: React.FC<{ d: typeof domMatches[0] }> = ({ d }) => (
                      <div className="bg-[#0a0a15] rounded-lg border border-gray-800/30 cursor-pointer hover:border-gray-600/50 transition-colors"
                        onClick={() => {
                          const el = document.getElementById(`dom-detail-${d.id}`);
                          if (el) el.classList.toggle('hidden');
                        }}>
                        <div className="flex items-center justify-between p-2">
                          <div className="flex items-center gap-2">
                            <span className={cn("text-[10px] font-bold w-5 text-center rounded px-1", d.result === 'W' ? 'text-emerald-400 bg-emerald-500/10' : d.result === 'L' ? 'text-rose-400 bg-rose-500/10' : 'text-gray-400 bg-gray-500/10')}>{d.result}</span>
                            <span className="text-xs text-white font-medium">{d.fullOpponent}</span>
                            <span className="text-[10px] text-gray-400">{d.gf}-{d.ga}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {d.match_date && <span className="text-[9px] text-gray-500">{d.match_date}</span>}
                            <span className={cn("text-sm font-bold min-w-[32px] text-right", d.dominance > 60 ? 'text-emerald-400' : d.dominance >= 55 ? 'text-amber-400' : 'text-rose-400')}>{d.dominance}</span>
                          </div>
                        </div>
                        <div id={`dom-detail-${d.id}`} className="hidden px-2 pb-2">
                          <div className="border-t border-gray-800 pt-2 space-y-1">
                            {d.breakdown.map((b: any) => (
                              <div key={b.label} className="flex items-center justify-between text-[10px]">
                                <span className="text-gray-300">{b.label}</span>
                                <div className="flex items-center gap-2">
                                  <span className="text-white font-medium">{typeof b.value === 'number' ? (b.value % 1 === 0 ? b.value : b.value.toFixed(1)) : b.value}</span>
                                  <div className="w-16 h-1.5 bg-gray-800 rounded-full overflow-hidden">
                                    <div className="h-full rounded-full" style={{ width: `${Math.min(b.contribution, 100)}%`, backgroundColor: b.contribution >= 65 ? '#34d399' : b.contribution >= 40 ? '#fbbf24' : '#fb7185' }} />
                                  </div>
                                  <span className={cn("w-8 text-right font-medium", b.contribution >= 65 ? 'text-emerald-400' : b.contribution >= 40 ? 'text-amber-400' : 'text-rose-400')}>{b.contribution}%</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                    return (
                      <div className="mt-4 space-y-1">
                        <div className="text-[10px] text-gray-400 uppercase tracking-wider mb-2">Top Dominant Matches (tap to see breakdown)</div>
                        {top5.map((d) => <DomMatchRow key={d.id} d={d} />)}
                        {rest.length > 0 && (
                          <>
                            <div id="dom-rest-matches" className="hidden space-y-1">
                              {rest.map((d) => <DomMatchRow key={d.id} d={d} />)}
                            </div>
                            <button
                              id="dom-show-all-btn"
                              className="w-full mt-2 py-2 text-xs text-gray-400 hover:text-white bg-[#0a0a15] rounded-lg border border-gray-800/30 hover:border-gray-600/50 transition-colors"
                              onClick={() => {
                                const restEl = document.getElementById('dom-rest-matches');
                                const btnEl = document.getElementById('dom-show-all-btn');
                                if (restEl && btnEl) {
                                  const isHidden = restEl.classList.contains('hidden');
                                  restEl.classList.toggle('hidden');
                                  btnEl.textContent = isHidden ? `Hide (${rest.length} matches)` : `Show All Matches (${rest.length} more)`;
                                }
                              }}>
                              Show All Matches ({rest.length} more)
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            })()}

            {/* Option 11: Spider/Radar Chart */}
            {teamStats && matches.length > 0 && (() => {
              const radarData = [
                { stat: 'Possession', value: parseFloat(teamStats.average_possession) || 0, max: 80, description: 'Average ball possession percentage. Higher means more time on the ball. Max reference: 80%.', drillKey: 'possession' },
                { stat: 'xG', value: (parseFloat(teamStats.xg) || 0) * 20, max: 60, description: 'Expected Goals per match ×20 for scaling. Measures the quality of chances created based on shot positions. Higher = better chance creation.', drillKey: 'xg' },
                { stat: 'Pass Acc', value: parseFloat(teamStats.avg_pass_accuracy) || 0, max: 100, description: 'Average pass completion rate. Shows how precise the team is with passing. 100% = perfect passing.', drillKey: 'pass_accuracy' },
                { stat: 'Shot Conv', value: parseFloat(teamStats.shot_conversion) || 0, max: 30, description: 'Percentage of total shots that result in goals. Higher = more clinical finishing. Max reference: 30%.', drillKey: 'shot_conversion' },
                { stat: 'Clean Sheets', value: matches.filter(m => m.goals_against === 0).length / matches.length * 100, max: 100, description: `Percentage of matches where you conceded zero goals. Currently ${matches.filter(m => m.goals_against === 0).length} out of ${matches.length} matches.`, drillKey: 'goals_against' },
                { stat: 'Win Rate', value: matches.filter(m => m.goals_for > m.goals_against).length / matches.length * 100, max: 100, description: `Percentage of matches won. Currently ${matches.filter(m => m.goals_for > m.goals_against).length} wins out of ${matches.length} matches.`, drillKey: 'result' },
              ].filter(d => d.value > 0).map(d => ({ ...d, normalized: Math.min((d.value / d.max) * 100, 100) }));
              if (radarData.length < 3) return null;
              return (
                <div id="section-team-profile" style={sectionStyle('section-team-profile')} className="bg-[#12121c] rounded-2xl border border-gray-800 p-3 sm:p-5 shadow-lg shadow-black/30">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-bold flex items-center gap-2 text-white">
                      <Activity className="w-5 h-5" style={{ color: theme.primary }} />
                      Team Profile
                    </h2>
                    <button
                      onClick={() => setShowTeamProfileInfo(!showTeamProfileInfo)}
                      className={cn("text-xs font-medium px-2.5 py-1 rounded-lg border transition-colors flex items-center gap-1",
                        showTeamProfileInfo ? 'border-blue-500/40 bg-blue-500/10 text-blue-400' : 'border-gray-700 text-gray-400 hover:text-gray-200 hover:bg-gray-800'
                      )}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {showTeamProfileInfo ? 'Hide Info' : 'What is this?'}
                    </button>
                  </div>
                  {showTeamProfileInfo && (
                    <div className="mb-4 space-y-2 bg-gray-800/30 rounded-lg p-3">
                      <p className="text-xs text-gray-400 mb-2">The radar chart shows your team's strengths across 6 key metrics. Each axis represents a stat normalized to a percentage scale — the bigger the shape, the stronger you are overall. Tap any stat below to see match-by-match data.</p>
                      {radarData.map(d => (
                        <div key={d.stat} className="flex items-start gap-2 text-xs cursor-pointer hover:bg-gray-700/30 rounded-md p-1.5 -m-1.5 transition-colors" onClick={() => setStatDrillDown({ title: d.stat, key: d.drillKey })}>
                          <span className="font-semibold text-white min-w-[80px] flex-shrink-0">{d.stat}</span>
                          <span className="text-gray-400">{d.description}</span>
                          <span className="ml-auto font-bold flex-shrink-0" style={{ color: theme.primary }}>{d.normalized.toFixed(0)}%</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="h-48 sm:h-64 cursor-pointer" onClick={() => setShowTeamProfileInfo(true)}>
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart data={radarData}>
                        <PolarGrid stroke={isDarkMode ? '#374151' : '#d1d5db'} />
                        <PolarAngleAxis dataKey="stat" tick={{ fill: chartAxisFill, fontSize: 9 }} />
                        <PolarRadiusAxis tick={false} domain={[0, 100]} axisLine={false} />
                        <Radar name="Team" dataKey="normalized" stroke={theme.primary} fill={theme.primary} fillOpacity={0.25} strokeWidth={2} />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                  {!showTeamProfileInfo && (
                    <p className="text-[10px] text-gray-600 text-center mt-1">Tap chart to see stat details</p>
                  )}
                </div>
              );
            })()}

            {/* Option 7: Goal Partnerships (inline) */}
            {matches.length > 0 && goalPartnershipsData?.partnerships?.length > 0 && (() => {
              const filtered = goalPartnershipsData.partnerships.filter((p: any) => Number(p.count) >= 2);
              if (filtered.length === 0) return null;
              return (
                <div id="section-partnerships" style={sectionStyle('section-partnerships')} className="bg-[#12121c] rounded-2xl border border-gray-800 p-3 sm:p-5 shadow-lg shadow-black/30">
                  <h2 className="text-lg font-bold mb-3 flex items-center gap-2 text-white">
                    <GitBranch className="w-5 h-5" style={{ color: theme.primary }} />
                    Goal Partnerships
                  </h2>
                  <p className="text-[10px] text-gray-500 mb-3">Top scorer-assister combinations (min. 2 goals). Tap to see matches.</p>
                  <div className="space-y-1.5">
                    {filtered.slice(0, showAllPartnerships ? undefined : 5).map((p: any, i: number) => (
                      <div key={i}>
                        <div
                          className="flex items-center gap-2 bg-[#0a0a15] rounded-lg p-2.5 border border-gray-800/30 cursor-pointer hover:border-gray-600/50 transition-colors"
                          onClick={async () => {
                            const elId = `partnership-detail-${p.player_id}-${p.assist_player_id}`;
                            const el = document.getElementById(elId);
                            if (el && !el.classList.contains('hidden')) {
                              el.classList.add('hidden');
                              return;
                            }
                            try {
                              const compParam = selectedCompetition !== 'All' ? `?competition=${encodeURIComponent(selectedCompetition)}` : '';
                              const res = await fetch(`/api/seasons/${selectedSeason!.id}/goal-partnerships/${p.player_id}/${p.assist_player_id}${compParam}`);
                              const data = await res.json();
                              const container = document.getElementById(elId);
                              if (container) {
                                container.innerHTML = (data.matches || []).map((m: any) =>
                                  `<div class="flex items-center justify-between text-[10px] py-1 border-b border-gray-800/30 last:border-0">
                                    <span class="text-gray-300">${m.opponent}</span>
                                    <span class="text-gray-500">${m.goals_for}-${m.goals_against}</span>
                                    <span class="text-gray-500">${m.minute ? m.minute + "'" : ''}</span>
                                    <span class="text-gray-600">${m.match_date || ''}</span>
                                  </div>`
                                ).join('');
                                container.classList.remove('hidden');
                              }
                            } catch (_) {}
                          }}
                        >
                          <span className="text-xs font-bold text-gray-600 w-5">#{i + 1}</span>
                          <span className="text-sm text-blue-400 font-medium">{p.assister_name}</span>
                          <span className="text-gray-600 text-xs">→</span>
                          <span className="text-sm text-emerald-400 font-medium">{p.scorer_name}</span>
                          <div className="ml-auto flex items-center gap-1">
                            <span className="text-lg font-bold text-white">{p.count}</span>
                            <span className="text-[9px] text-gray-500">goals</span>
                          </div>
                        </div>
                        <div id={`partnership-detail-${p.player_id}-${p.assist_player_id}`} className="hidden bg-[#080812] rounded-b-lg px-3 py-2 border-x border-b border-gray-800/30" />
                      </div>
                    ))}
                  </div>
                  {filtered.length > 5 && (
                    <button
                      className="w-full mt-2 py-2 text-sm font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1 rounded-lg"
                      style={{ color: theme.primary }}
                      onClick={() => setShowAllPartnerships(!showAllPartnerships)}
                    >
                      <ChevronDown className={cn("w-4 h-4 transition-transform", showAllPartnerships && "rotate-180")} /> {showAllPartnerships ? 'Show Less' : `View All ${filtered.length} Partnerships`}
                    </button>
                  )}
                </div>
              );
            })()}

            {/* Option 6: Player Impact Score */}
            {playerStats.length > 0 && matches.length > 0 && (() => {
              const impactScores = playerStats.map(p => {
                const playerMatches = matches.filter(m => (m.player_stats || []).some(ps => ps.name === p.name));
                const winsWithPlayer = playerMatches.filter(m => m.goals_for > m.goals_against).length;
                const winRateWith = playerMatches.length > 0 ? (winsWithPlayer / playerMatches.length) * 100 : 0;
                const goalsPerMatch = playerMatches.length > 0 ? p.goals / playerMatches.length : 0;
                const assistsPerMatch = playerMatches.length > 0 ? p.assists / playerMatches.length : 0;
                const rating = p.avg_rating || 0;
                // Weighted impact: 30% win rate contribution, 25% goals/match, 20% assists/match, 25% avg rating
                const impact = (winRateWith * 0.30) + (goalsPerMatch * 25 * 0.25) + (assistsPerMatch * 25 * 0.20) + (rating * 3 * 0.25);
                return { ...p, impact: Number(impact.toFixed(1)), winRateWith: Number(winRateWith.toFixed(0)), playerMatches: playerMatches.length, goalsPerMatch, assistsPerMatch };
              }).filter(p => p.playerMatches >= 20).sort((a, b) => b.impact - a.impact);

              if (impactScores.length === 0) return null;
              const displayedImpact = showAllImpact ? impactScores : impactScores.slice(0, 5);
              return (
                <div id="section-impact" style={sectionStyle('section-impact')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
                  <div className="px-5 py-3 border-b border-gray-800 flex items-center justify-between">
                    <span className="flex items-center gap-2">
                      <Zap className="w-5 h-5 text-amber-400" />
                      <h3 className="text-lg font-bold text-white">Player Impact Score</h3>
                    </span>
                    {impactScores.length > 5 && (
                      <button
                        onClick={() => setShowAllImpact(!showAllImpact)}
                        className="text-xs font-medium px-3 py-1 rounded-lg border border-gray-700 text-gray-300 hover:bg-gray-800 transition-colors flex items-center gap-1"
                      >
                        {showAllImpact ? <><ChevronUp className="w-3.5 h-3.5" /> Top 5</> : <><ChevronDown className="w-3.5 h-3.5" /> View All {impactScores.length}</>}
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-gray-800/50">
                    {displayedImpact.map((p, i) => (
                      <button key={p.name} className="w-full px-5 py-3 flex items-center gap-3 hover:bg-gray-800/30 transition-colors text-left" onClick={() => handlePlayerClick(p)}>
                        <span className={cn("w-6 text-center font-bold text-sm", i === 0 ? 'text-amber-400' : i === 1 ? 'text-gray-300' : i === 2 ? 'text-amber-700' : 'text-gray-600')}>
                          {i + 1}
                        </span>
                        <div className="flex-1 min-w-0">
                          <span className="text-sm font-medium text-white">{p.name}</span>
                          <div className="text-[10px] text-gray-500">{p.winRateWith}% win rate</div>
                        </div>
                        <div className="flex items-center gap-3 text-xs">
                          <span className="text-emerald-400">{p.goals}G</span>
                          <span className="text-blue-400">{p.assists}A</span>
                          {p.avg_rating ? <span className="text-gray-400">{p.avg_rating.toFixed(1)}★</span> : null}
                        </div>
                        <div className="w-16 text-right">
                          <span className="text-lg font-bold" style={{ color: theme.primary }}>{p.impact}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Chart Section */}
            {playerStats.some(p => p.goals > 0 || p.assists > 0) && (() => {
              const allContributors = [...playerStats].filter(p => p.goals > 0 || p.assists > 0).sort((a,b) => (b.goals + b.assists) - (a.goals + a.assists));
              const chartData = allContributors.slice(0, 5);
              return (
              <div id="section-contributions" style={sectionStyle('section-contributions')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
                <div className="px-5 py-3 border-b border-gray-800 flex items-center gap-2">
                  <Activity className="w-5 h-5" style={{ color: theme.primary }} />
                  <h3 className="text-lg font-bold text-white">Goal Contributions</h3>
                </div>
                <div className="p-5">
                  {chartData.length > 0 ? (
                    <div className="h-[320px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={chartData}
                          margin={{ top: 20, right: 30, left: 20, bottom: 50 }}
                          barSize={40}
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#1e1e2e" />
                          <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: chartAxisFill, fontSize: 12, dy: 8 }} angle={-20} textAnchor="end" interval={0} />
                          <YAxis axisLine={false} tickLine={false} tick={{ fill: chartAxisFill, fontSize: 12 }} />
                          <RechartsTooltip
                            cursor={{fill: '#1a1a2e'}}
                            contentStyle={{ borderRadius: '8px', border: '1px solid #4b5563', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.3)', backgroundColor: '#2d2d3f', color: '#ffffff' }} labelStyle={{ color: '#ffffff' }} itemStyle={{ color: '#ffffff' }}
                          />
                          <Bar dataKey="goals" stackId="a" fill="#10b981" name="Goals" radius={[0, 0, 4, 4]} cursor="pointer" onClick={(data: any) => { if (data?.name) navigateToPlayerGoals(data.name); }} />
                          <Bar dataKey="assists" stackId="a" fill="#3b82f6" name="Assists" radius={[4, 4, 0, 0]} cursor="pointer" onClick={(data: any) => { if (data?.name) navigateToPlayerGoals(data.name); }} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p className="text-center text-sm text-gray-500 py-6">No goal contributions yet</p>
                  )}
                  <div className="flex justify-center pt-3">
                    <button
                      onClick={() => setShowGoalContribDetails(true)}
                      className="text-sm font-medium px-4 py-2 rounded-lg border border-gray-700 text-gray-300 hover:bg-gray-800 transition-colors"
                    >
                      View All Contributors ({allContributors.length})
                    </button>
                  </div>
                </div>

                {showGoalContribDetails && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
                    onClick={() => setShowGoalContribDetails(false)}
                  >
                    <motion.div
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.9, opacity: 0 }}
                      className="bg-[#12121c] rounded-2xl border border-gray-800 w-full max-w-md max-h-[80vh] overflow-hidden shadow-2xl"
                      onClick={e => e.stopPropagation()}
                    >
                      <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <Activity className="w-5 h-5" style={{ color: theme.primary }} />
                          <h3 className="text-lg font-bold text-white">All Goal Contributors</h3>
                        </span>
                        <button onClick={() => setShowGoalContribDetails(false)} className="text-gray-400 hover:text-white transition-colors">
                          <X className="w-5 h-5" />
                        </button>
                      </div>
                      <div className="overflow-y-auto max-h-[calc(80vh-60px)]">
                        <table className="w-full text-sm">
                          <thead className="sticky top-0 bg-[#12121c]">
                            <tr className="border-b border-gray-800">
                              <th className="text-left px-4 py-2 text-gray-400 font-medium">Player</th>
                              <th className="text-center px-2 py-2 text-emerald-400 font-medium">Goals</th>
                              <th className="text-center px-2 py-2 text-blue-400 font-medium">Assists</th>
                              <th className="text-center px-4 py-2 text-gray-400 font-medium">Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-800/60">
                            {allContributors.map((p) => (
                              <tr key={p.name} className="hover:bg-gray-800/30">
                                <td className="px-4 py-2.5 text-gray-200 font-medium cursor-pointer hover:text-emerald-400 transition-colors" onClick={() => { setShowGoalContribDetails(false); navigateToPlayerGoals(p.name); }}>{p.name}</td>
                                <td className="px-2 py-2.5 text-center text-emerald-400">{p.goals}</td>
                                <td className="px-2 py-2.5 text-center text-blue-400">{p.assists}</td>
                                <td className="px-4 py-2.5 text-center text-white font-semibold">{p.goals + p.assists}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </motion.div>
                  </motion.div>
                )}
              </div>
              );
            })()}

            {/* Position Pie Charts */}
            {playerStats.length > 0 && (
              <div id="section-position-charts" style={sectionStyle('section-position-charts')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
                <div className="px-5 py-3 border-b border-gray-800 flex items-center gap-2">
                  <Users className="w-5 h-5" style={{ color: theme.primary }} />
                  <h3 className="text-lg font-bold text-white">Goals & Assists by Position</h3>
                </div>
                <div className="p-5">
                  {positionGoalsData.length === 0 && positionAssistsData.length === 0 ? (
                    <div className="text-center py-8 text-gray-500">
                      <Users className="w-10 h-10 mx-auto mb-3 opacity-20" />
                      <p className="text-sm">Click a player's name to open their card and set their position</p>
                      <p className="text-xs mt-1 opacity-70">Position charts will appear once positions are assigned</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {positionGoalsData.length > 0 && (
                        <div>
                          <p className="text-sm font-semibold text-center text-gray-400 mb-2">Goals by Position</p>
                          <div className="h-56 relative">
                            <ResponsiveContainer width="100%" height="100%">
                              <PieChart>
                                <Pie
                                  data={positionGoalsData}
                                  cx="50%"
                                  cy="50%"
                                  innerRadius={45}
                                  outerRadius={75}
                                  dataKey="value"
                                  paddingAngle={3}
                                  isAnimationActive={false}
                                  onMouseEnter={(_, index) => setHoveredPieSegment({ type: 'goals', index })}
                                  onMouseLeave={() => setHoveredPieSegment(prev => prev?.type === 'goals' ? null : prev)}
                                  onClick={(_, index) => setHoveredPieSegment(prev => prev?.type === 'goals' && prev.index === index ? null : { type: 'goals', index })}
                                >
                                  {positionGoalsData.map((entry) => (
                                    <Cell key={entry.name} fill={POSITION_COLORS[entry.name] || '#94a3b8'} stroke={selectedPositionChart?.position === entry.name && selectedPositionChart?.type === 'goals' ? '#ffffff' : 'none'} strokeWidth={selectedPositionChart?.position === entry.name && selectedPositionChart?.type === 'goals' ? 2 : 0} cursor="pointer" onClick={() => setSelectedPositionChart(prev => prev?.position === entry.name && prev?.type === 'goals' ? null : { position: entry.name, type: 'goals' })} />
                                  ))}
                                </Pie>
                                <Legend
                                  formatter={(value) => POSITION_LABELS[value as string] || value}
                                  onClick={(entry) => {
                                    const name = entry.value as string;
                                    setSelectedPositionChart(prev => prev?.position === name && prev?.type === 'goals' ? null : { position: name, type: 'goals' });
                                  }}
                                  wrapperStyle={{ cursor: 'pointer' }}
                                />
                              </PieChart>
                            </ResponsiveContainer>
                            {hoveredPieSegment?.type === 'goals' && positionGoalsData[hoveredPieSegment.index] && (
                              <div className="absolute inset-0 flex items-center justify-center pointer-events-none" style={{ paddingBottom: '2rem' }}>
                                <div className="text-center">
                                  <div className="text-xl font-bold text-white">{positionGoalsData[hoveredPieSegment.index].value}</div>
                                  <div className="text-[10px] text-gray-400">{POSITION_LABELS[positionGoalsData[hoveredPieSegment.index].name] || positionGoalsData[hoveredPieSegment.index].name}</div>
                                </div>
                              </div>
                            )}
                          </div>
                          {selectedPositionChart?.type === 'goals' && (() => {
                            const pos = selectedPositionChart.position;
                            const players = playerStats
                              .filter(p => p.position === pos && p.goals > 0)
                              .sort((a, b) => b.goals - a.goals);
                            return (
                              <div className="mt-3 bg-[#1a1a2e] rounded-xl border border-gray-700/50 overflow-hidden">
                                <div className="px-3 py-2 border-b border-gray-700/50 flex items-center justify-between">
                                  <span className="text-xs font-semibold text-gray-300">
                                    <span style={{ color: POSITION_COLORS[pos] }}>{POSITION_LABELS[pos] || pos}</span> — Scorers
                                  </span>
                                  <button onClick={() => setSelectedPositionChart(null)} className="text-gray-500 hover:text-gray-300 text-xs">✕</button>
                                </div>
                                <div className="max-h-40 overflow-y-auto">
                                  {players.map((p, i) => (
                                    <div key={p.id} className="px-3 py-1.5 flex items-center justify-between text-xs border-b border-gray-800/50 last:border-0 hover:bg-white/5">
                                      <span className="text-gray-300">
                                        <span className="text-gray-500 w-5 inline-block">{i + 1}.</span> {p.name}
                                      </span>
                                      <span className="font-bold" style={{ color: POSITION_COLORS[pos] }}>{p.goals}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                      {positionAssistsData.length > 0 && (
                        <div>
                          <p className="text-sm font-semibold text-center text-gray-400 mb-2">Assists by Position</p>
                          <div className="h-56 relative">
                            <ResponsiveContainer width="100%" height="100%">
                              <PieChart>
                                <Pie
                                  data={positionAssistsData}
                                  cx="50%"
                                  cy="50%"
                                  innerRadius={45}
                                  outerRadius={75}
                                  dataKey="value"
                                  paddingAngle={3}
                                  isAnimationActive={false}
                                  onMouseEnter={(_, index) => setHoveredPieSegment({ type: 'assists', index })}
                                  onMouseLeave={() => setHoveredPieSegment(prev => prev?.type === 'assists' ? null : prev)}
                                  onClick={(_, index) => setHoveredPieSegment(prev => prev?.type === 'assists' && prev.index === index ? null : { type: 'assists', index })}
                                >
                                  {positionAssistsData.map((entry) => (
                                    <Cell key={entry.name} fill={POSITION_COLORS[entry.name] || '#94a3b8'} stroke={selectedPositionChart?.position === entry.name && selectedPositionChart?.type === 'assists' ? '#ffffff' : 'none'} strokeWidth={selectedPositionChart?.position === entry.name && selectedPositionChart?.type === 'assists' ? 2 : 0} cursor="pointer" onClick={() => setSelectedPositionChart(prev => prev?.position === entry.name && prev?.type === 'assists' ? null : { position: entry.name, type: 'assists' })} />
                                  ))}
                                </Pie>
                                <Legend
                                  formatter={(value) => POSITION_LABELS[value as string] || value}
                                  onClick={(entry) => {
                                    const name = entry.value as string;
                                    setSelectedPositionChart(prev => prev?.position === name && prev?.type === 'assists' ? null : { position: name, type: 'assists' });
                                  }}
                                  wrapperStyle={{ cursor: 'pointer' }}
                                />
                              </PieChart>
                            </ResponsiveContainer>
                            {hoveredPieSegment?.type === 'assists' && positionAssistsData[hoveredPieSegment.index] && (
                              <div className="absolute inset-0 flex items-center justify-center pointer-events-none" style={{ paddingBottom: '2rem' }}>
                                <div className="text-center">
                                  <div className="text-xl font-bold text-white">{positionAssistsData[hoveredPieSegment.index].value}</div>
                                  <div className="text-[10px] text-gray-400">{POSITION_LABELS[positionAssistsData[hoveredPieSegment.index].name] || positionAssistsData[hoveredPieSegment.index].name}</div>
                                </div>
                              </div>
                            )}
                          </div>
                          {selectedPositionChart?.type === 'assists' && (() => {
                            const pos = selectedPositionChart.position;
                            const players = playerStats
                              .filter(p => p.position === pos && p.assists > 0)
                              .sort((a, b) => b.assists - a.assists);
                            return (
                              <div className="mt-3 bg-[#1a1a2e] rounded-xl border border-gray-700/50 overflow-hidden">
                                <div className="px-3 py-2 border-b border-gray-700/50 flex items-center justify-between">
                                  <span className="text-xs font-semibold text-gray-300">
                                    <span style={{ color: POSITION_COLORS[pos] }}>{POSITION_LABELS[pos] || pos}</span> — Assisters
                                  </span>
                                  <button onClick={() => setSelectedPositionChart(null)} className="text-gray-500 hover:text-gray-300 text-xs">✕</button>
                                </div>
                                <div className="max-h-40 overflow-y-auto">
                                  {players.map((p, i) => (
                                    <div key={p.id} className="px-3 py-1.5 flex items-center justify-between text-xs border-b border-gray-800/50 last:border-0 hover:bg-white/5">
                                      <span className="text-gray-300">
                                        <span className="text-gray-500 w-5 inline-block">{i + 1}.</span> {p.name}
                                      </span>
                                      <span className="font-bold" style={{ color: POSITION_COLORS[pos] }}>{p.assists}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            {/* Goal Timing Chart */}
            {hasGoalTimingData && goalTimingChartData.some(d => d.goals > 0) && (
              <div id="section-goals-timing" style={sectionStyle('section-goals-timing')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
                <div className="px-5 py-3 border-b border-gray-800 flex items-center gap-2">
                  <Timer className="w-5 h-5" style={{ color: theme.primary }} />
                  <h3 className="text-lg font-bold text-white">Goals by Time Period</h3>
                </div>
                <div className="p-3 sm:p-5">
                  <div className="h-52 sm:h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={goalTimingChartData} barSize={window.innerWidth < 640 ? 18 : 28}>
                        <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                        <XAxis
                          dataKey="period"
                          tick={{ fill: '#9ca3af', fontSize: window.innerWidth < 640 ? 8 : 11 }}
                          axisLine={{ stroke: '#374151' }}
                          tickLine={false}
                          interval={0}
                        />
                        <YAxis
                          tick={{ fill: '#9ca3af', fontSize: 11 }}
                          axisLine={{ stroke: '#374151' }}
                          tickLine={false}
                          allowDecimals={false}
                        />
                        <RechartsTooltip
                          formatter={(value) => [`${value} goals`, 'Goals']}
                          contentStyle={{ borderRadius: '8px', border: '1px solid #4b5563', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.3)', backgroundColor: '#2d2d3f', color: '#ffffff' }} labelStyle={{ color: '#ffffff' }} itemStyle={{ color: '#ffffff' }}
                        />
                        <Bar dataKey="goals" radius={[6, 6, 0, 0]} cursor="pointer" onClick={(_: any, index: number) => {
                          const period = goalTimingChartData[index]?.period;
                          if (period && goalTimingDetails?.[period]?.length) {
                            setSelectedGoalPeriod(selectedGoalPeriod === period ? null : period);
                          }
                        }}>
                          {goalTimingChartData.map((entry, i) => (
                            <Cell key={entry.period} fill={selectedGoalPeriod === entry.period ? '#f59e0b' : (i < 4 ? '#10b981' : '#e5e7eb')} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex justify-center gap-4 mt-2 text-[10px] text-gray-500">
                    <span className="flex items-center gap-1"><div className="w-3 h-2 rounded-sm bg-emerald-500" /> 1st Half</span>
                    <span className="flex items-center gap-1"><div className="w-3 h-2 rounded-sm bg-gray-200" /> 2nd Half</span>
                  </div>
                  <AnimatePresence>
                    {selectedGoalPeriod && goalTimingDetails?.[selectedGoalPeriod] && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="mt-4 border-t border-gray-800 pt-4">
                          <div className="flex items-center justify-between mb-3">
                            <h4 className="text-sm font-bold text-white flex items-center gap-2">
                              <Target className="w-3.5 h-3.5" style={{ color: theme.primary }} />
                              Goals in {selectedGoalPeriod}'
                            </h4>
                            <button onClick={() => setSelectedGoalPeriod(null)} className="text-xs text-gray-500 hover:text-white transition-colors">
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="space-y-1.5 max-h-48 overflow-y-auto">
                            {goalTimingDetails[selectedGoalPeriod].map((g, i) => (
                              <div key={i} className="flex items-center gap-2 sm:gap-3 bg-[#0f0f1a] px-2 sm:px-3 py-2 rounded-lg border border-gray-800/50 text-xs sm:text-sm">
                                <span className="text-[10px] sm:text-xs font-mono font-bold text-amber-400 w-7 sm:w-8 flex-shrink-0">{g.minute}'</span>
                                <span className="font-semibold text-white flex-1 truncate cursor-pointer hover:text-emerald-400 transition-colors" onClick={() => navigateToPlayer(g.player_name)}>
                                  {g.player_name}
                                  {g.is_penalty && <span className="text-amber-400 text-[10px] sm:text-xs font-normal ml-1">(P)</span>}
                                </span>
                                <span className="text-[10px] sm:text-xs text-gray-400 truncate max-w-[100px] sm:max-w-[140px]">
                                  vs {g.opponent} ({g.score})
                                </span>
                                <span className="text-xs text-gray-600 flex-shrink-0">
                                  {g.match_date ? new Date(g.match_date + 'T00:00:00').toLocaleDateString('en-GB') : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            )}

            {/* Streaks Widget */}
            <div id="section-streaks" style={sectionStyle('section-streaks')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
              <div className="px-5 py-3 border-b border-gray-800 flex items-center gap-2">
                <Flame className="w-5 h-5 text-orange-400" />
                <h3 className="text-lg font-bold text-white">Active Streaks</h3>
              </div>
              <div className="p-0">
                <div className="divide-y divide-gray-800/80">
                  <StreakItem
                    label="Overall Win Streak"
                    value={streaks?.overallWinStreak || 0}
                    suffix="Matches"
                    icon={<Trophy className="w-4 h-4 text-amber-500" />}
                    onClick={streaks && streaks.overallWinStreak > 0 ? () => setStreakDetail({ title: 'Overall Win Streak', matches: streaks.overallWinStreakMatches }) : undefined}
                  />
                  <StreakItem
                    label="League Win Streak"
                    value={streaks?.leagueWinStreak || 0}
                    suffix="Matches"
                    icon={<Trophy className="w-4 h-4 text-emerald-500" />}
                    onClick={streaks && streaks.leagueWinStreak > 0 ? () => setStreakDetail({ title: 'League Win Streak', matches: streaks.leagueWinStreakMatches }) : undefined}
                  />
                  <StreakItem
                    label="Clean Sheets"
                    value={streaks?.cleanSheetStreak || 0}
                    suffix="Matches"
                    icon={<Shield className="w-4 h-4 text-blue-500" />}
                    onClick={streaks && streaks.cleanSheetStreak > 0 ? () => setStreakDetail({ title: 'Clean Sheet Streak', matches: streaks.cleanSheetStreakMatches }) : undefined}
                  />

                  {streaks?.topScoringStreak && streaks.topScoringStreak.maxMatches > 0 && (
                    <div
                      className="p-4 flex items-center justify-between hover:bg-gray-800/40 transition-colors cursor-pointer"
                      onClick={() => setStreakDetail({ title: 'Scoring Streak', matches: streaks.topScoringStreak!.matches, playerName: streaks.topScoringStreak!.name, statKey: 'goals' })}
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-rose-500/15 rounded-lg"><Target className="w-4 h-4 text-rose-400" /></div>
                        <div>
                          <p className="text-sm font-medium text-white">Scoring Streak</p>
                          <p className="text-xs text-gray-500 hover:text-emerald-400 cursor-pointer transition-colors" onClick={(e) => { e.stopPropagation(); navigateToPlayer(streaks.topScoringStreak!.name); }}>{streaks.topScoringStreak.name}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="text-right">
                          <p className="font-bold text-white">{streaks.topScoringStreak.maxMatches} <span className="text-xs font-normal text-gray-500">Matches</span></p>
                          <p className="text-xs font-medium text-emerald-400">{streaks.topScoringStreak.maxGoals} Goals</p>
                        </div>
                        <ChevronDown className="w-3.5 h-3.5 text-gray-600" />
                      </div>
                    </div>
                  )}

                  {streaks?.topAssistStreak && streaks.topAssistStreak.maxMatches > 0 && (
                    <div
                      className="p-4 flex items-center justify-between hover:bg-gray-800/40 transition-colors cursor-pointer"
                      onClick={() => setStreakDetail({ title: 'Assist Streak', matches: streaks.topAssistStreak!.matches, playerName: streaks.topAssistStreak!.name, statKey: 'assists' })}
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-blue-500/15 rounded-lg"><Users className="w-4 h-4 text-blue-400" /></div>
                        <div>
                          <p className="text-sm font-medium text-white">Assist Streak</p>
                          <p className="text-xs text-gray-500 hover:text-blue-400 cursor-pointer transition-colors" onClick={(e) => { e.stopPropagation(); navigateToPlayer(streaks.topAssistStreak!.name); }}>{streaks.topAssistStreak.name}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="text-right">
                          <p className="font-bold text-white">{streaks.topAssistStreak.maxMatches} <span className="text-xs font-normal text-gray-500">Matches</span></p>
                          <p className="text-xs font-medium text-blue-400">{streaks.topAssistStreak.maxAssists} Assists</p>
                        </div>
                        <ChevronDown className="w-3.5 h-3.5 text-gray-600" />
                      </div>
                    </div>
                  )}

                  {/* Unbeaten Streak */}
                  <StreakItem
                    label="Unbeaten Run"
                    value={streaks?.unbeatenStreak || 0}
                    suffix="Matches"
                    icon={<Shield className="w-4 h-4 text-purple-500" />}
                    onClick={streaks && streaks.unbeatenStreak > 0 ? () => setStreakDetail({ title: 'Unbeaten Run', matches: streaks.unbeatenStreakMatches }) : undefined}
                  />

                  {/* Scoring Run Streak */}
                  <StreakItem
                    label="Scoring Run"
                    value={streaks?.scoringStreak || 0}
                    suffix="Matches"
                    icon={<Target className="w-4 h-4 text-amber-500" />}
                    onClick={streaks && streaks.scoringStreak > 0 ? () => setStreakDetail({ title: 'Scoring Run', matches: streaks.scoringStreakMatches }) : undefined}
                  />

                  {/* Season Best Records */}
                  {streaks && (streaks.bestOverallWinStreak > streaks.overallWinStreak || streaks.bestUnbeatenStreak > streaks.unbeatenStreak || streaks.bestCleanSheetStreak > streaks.cleanSheetStreak) && (
                    <div className="border-t border-gray-700/50 mt-1">
                      <p className="text-[10px] text-gray-500 uppercase tracking-wider px-4 pt-3 pb-1">Season Best</p>
                      {streaks.bestOverallWinStreak > streaks.overallWinStreak && (
                        <StreakItem label="Best Win Streak" value={streaks.bestOverallWinStreak} suffix="Matches" icon={<Trophy className="w-4 h-4 text-amber-500/50" />}
                          onClick={() => setStreakDetail({ title: 'Best Win Streak', matches: streaks.bestOverallWinStreakMatches })} />
                      )}
                      {streaks.bestUnbeatenStreak > streaks.unbeatenStreak && (
                        <StreakItem label="Best Unbeaten Run" value={streaks.bestUnbeatenStreak} suffix="Matches" icon={<Shield className="w-4 h-4 text-purple-500/50" />}
                          onClick={() => setStreakDetail({ title: 'Best Unbeaten Run', matches: streaks.bestUnbeatenStreakMatches })} />
                      )}
                      {streaks.bestCleanSheetStreak > streaks.cleanSheetStreak && (
                        <StreakItem label="Best Clean Sheet Run" value={streaks.bestCleanSheetStreak} suffix="Matches" icon={<Shield className="w-4 h-4 text-blue-500/50" />}
                          onClick={() => setStreakDetail({ title: 'Best Clean Sheet Run', matches: streaks.bestCleanSheetStreakMatches })} />
                      )}
                      {streaks.bestScoringRunStreak > streaks.scoringStreak && (
                        <StreakItem label="Best Scoring Run" value={streaks.bestScoringRunStreak} suffix="Matches" icon={<Target className="w-4 h-4 text-amber-500/50" />}
                          onClick={() => setStreakDetail({ title: 'Best Scoring Run', matches: streaks.bestScoringRunStreakMatches })} />
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>


        {/* Option 13: Milestones */}
        {matches.length > 0 && (() => {
          const totalGoals = matches.reduce((a, m) => a + m.goals_for, 0);
          const totalWins = matches.filter(m => m.goals_for > m.goals_against).length;
          const totalCS = matches.filter(m => m.goals_against === 0).length;
          const totalAssists = matches.reduce((a, m) => a + (m.player_stats || []).reduce((s: number, p: any) => s + (Number(p.assists) || 0), 0), 0);
          const milestones = [
            { label: 'Goals Scored', value: totalGoals, thresholds: [25, 50, 75, 100, 125, 150], icon: <Target className="w-4 h-4" />, drillKey: 'goals_for' },
            { label: 'Assists', value: totalAssists, thresholds: [15, 30, 50, 75, 100, 125], icon: <Zap className="w-4 h-4" />, drillKey: 'assists' },
            { label: 'Wins', value: totalWins, thresholds: [10, 20, 30, 40, 50], icon: <Trophy className="w-4 h-4" />, drillKey: 'result' },
            { label: 'Clean Sheets', value: totalCS, thresholds: [5, 10, 15, 20, 25], icon: <Shield className="w-4 h-4" />, drillKey: 'goals_against' },
          ];
          const activeMilestones = milestones.flatMap(m => {
            const nextThreshold = m.thresholds.find(t => t > m.value);
            const reached = m.thresholds.filter(t => m.value >= t);
            const lastReached = reached.length > 0 ? reached[reached.length - 1] : null;
            return [{
              ...m,
              reached: lastReached,
              next: nextThreshold || null,
              progress: nextThreshold ? (m.value / nextThreshold * 100) : 100,
              remaining: nextThreshold ? nextThreshold - m.value : 0,
            }];
          });
          return (
            <div id="section-milestones" style={sectionStyle('section-milestones')} className="bg-[#12121c] rounded-2xl border border-gray-800 p-3 sm:p-5 shadow-lg shadow-black/30">
              <h2 className="text-lg font-bold mb-4 flex items-center gap-2 text-white">
                <Award className="w-5 h-5 text-amber-400" />
                Season Milestones
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeMilestones.map(m => (
                  <div key={m.label} className="bg-[#0a0a15] rounded-xl p-3 border border-gray-800/30 cursor-pointer hover:border-gray-600 transition-colors" onClick={() => setStatDrillDown({ title: m.label, key: m.drillKey })}>
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-gray-400">{m.icon}</span>
                      <span className="text-xs font-semibold text-gray-300">{m.label}</span>
                      <span className="ml-auto text-sm font-bold text-white">{m.value}</span>
                    </div>
                    {m.next && (
                      <>
                        <div className="w-full bg-gray-800 rounded-full h-2 overflow-hidden">
                          <motion.div
                            className="h-full rounded-full"
                            style={{ backgroundColor: theme.primary }}
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.min(m.progress, 100)}%` }}
                            transition={{ duration: 1, ease: 'easeOut' }}
                          />
                        </div>
                        <div className="flex justify-between mt-1">
                          <span className="text-[9px] text-gray-600">{m.remaining} to go</span>
                          <span className="text-[9px] text-gray-600">Next: {m.next}</span>
                        </div>
                      </>
                    )}
                    {!m.next && m.reached && (
                      <div className="text-xs text-amber-400 font-semibold flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> All milestones reached!
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Option 14: End of Season Prediction (League Only) */}
        {matches.length >= 5 && matches.some(m => m.match_date) && (() => {
          // All projections are league-only to avoid inflating with CL/cup games
          const leagueMatchesForProj = matches.filter(m => LEAGUE_COMPETITIONS.has(m.competition));
          if (leagueMatchesForProj.length < 3) return null;
          const leaguePlayed = leagueMatchesForProj.length;
          const leagueGoals = leagueMatchesForProj.reduce((a, m) => a + m.goals_for, 0);
          const leagueAssists = leagueMatchesForProj.reduce((a, m) => a + (m.player_stats || []).reduce((s, ps) => s + ps.assists, 0), 0);
          const wins = leagueMatchesForProj.filter(m => m.goals_for > m.goals_against).length;
          const points = wins * 3 + leagueMatchesForProj.filter(m => m.goals_for === m.goals_against).length;
          // Use 36 for Israeli league, 38 for other leagues
          const isIsraeliLeague = leagueMatchesForProj.some(m => m.competition === "Ligat Ha'Al");
          const leagueTotal = isIsraeliLeague ? 36 : 38;
          const estimatedLeagueTotal = Math.max(leagueTotal, leaguePlayed);
          const remainingMatches = Math.max(0, estimatedLeagueTotal - leaguePlayed);
          // Season is considered ended if a newer season exists in the system
          const isSeasonEnded = !!(selectedSeason && seasons.some(s => s.id > selectedSeason.id));
          // Top scorer (league goals only)
          const leaguePlayerGoals: Record<string, number> = {};
          leagueMatchesForProj.forEach(m => (m.player_stats || []).forEach(ps => {
            if (ps.goals > 0) leaguePlayerGoals[ps.name] = (leaguePlayerGoals[ps.name] || 0) + ps.goals;
          }));
          const topScorerEntry = Object.entries(leaguePlayerGoals).sort((a, b) => b[1] - a[1])[0];
          const topScorerName = topScorerEntry?.[0];
          const topScorerGoals = topScorerEntry?.[1] || 0;

          // If season is ended, compute the projection from the FIRST HALF of matches
          // and check if the final actual totals met those targets
          if (isSeasonEnded) {
            const half = Math.max(3, Math.ceil(leaguePlayed / 2));
            const firstHalf = leagueMatchesForProj.slice(0, half);
            const fhPlayed = firstHalf.length;
            if (fhPlayed < 3) return null;
            const fhGoals = firstHalf.reduce((a, m) => a + m.goals_for, 0);
            const fhAssists = firstHalf.reduce((a, m) => a + (m.player_stats || []).reduce((s, ps) => s + ps.assists, 0), 0);
            const fhWins = firstHalf.filter(m => m.goals_for > m.goals_against).length;
            const fhPoints = fhWins * 3 + firstHalf.filter(m => m.goals_for === m.goals_against).length;
            const target = (val: number) => Math.round(val / fhPlayed * leaguePlayed);
            const tPoints = target(fhPoints);
            const tWins = target(fhWins);
            const tGoals = target(fhGoals);
            const tAssists = target(fhAssists);
            // Top scorer first-half projection target
            const fhPlayerGoals: Record<string, number> = {};
            firstHalf.forEach(m => (m.player_stats || []).forEach(ps => {
              if (ps.goals > 0) fhPlayerGoals[ps.name] = (fhPlayerGoals[ps.name] || 0) + ps.goals;
            }));
            const fhTopEntry = Object.entries(fhPlayerGoals).sort((a, b) => b[1] - a[1])[0];
            const fhTopName = fhTopEntry?.[0];
            const fhTopGoals = fhTopEntry?.[1] || 0;
            const tTopScorerGoals = fhTopName ? Math.round(fhTopGoals / fhPlayed * leaguePlayed) : 0;
            const targetTopActual = fhTopName ? (leaguePlayerGoals[fhTopName] || 0) : 0;
            return (
              <div id="section-projection" style={sectionStyle('section-projection')} className="bg-[#12121c] rounded-2xl border border-gray-800 p-3 sm:p-5 shadow-lg shadow-black/30">
                <h2 className="text-lg font-bold mb-2 flex items-center gap-2 text-white">
                  <Eye className="w-5 h-5" style={{ color: theme.primary }} />
                  League Projection — Final Result
                </h2>
                <p className="text-[10px] text-gray-500 mb-4">Season ended. Targets below were projected from the first {fhPlayed} league matches. Check mark = target met or exceeded.</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { label: 'Points', target: tPoints, actual: points, higherBetter: true },
                    { label: 'Wins', target: tWins, actual: wins, higherBetter: true },
                    { label: 'Goals', target: tGoals, actual: leagueGoals, higherBetter: true },
                    { label: 'Assists', target: tAssists, actual: leagueAssists, higherBetter: true },
                  ].map(p => {
                    const met = p.higherBetter ? p.actual >= p.target : p.actual <= p.target;
                    return (
                      <div key={p.label} className={cn("rounded-lg p-3 text-center border", met ? "bg-emerald-500/5 border-emerald-500/30" : "bg-rose-500/5 border-rose-500/30")}>
                        <div className="text-[9px] text-gray-500 uppercase tracking-wider">{p.label}</div>
                        <div className="text-xl font-bold text-white flex items-center justify-center gap-1">
                          {p.actual}
                          {met ? <Check className="w-4 h-4 text-emerald-400" /> : <X className="w-4 h-4 text-rose-400" />}
                        </div>
                        <div className="text-[10px] text-gray-600">Target: {p.target}</div>
                      </div>
                    );
                  })}
                </div>
                {fhTopName && (
                  <div className={cn("mt-3 rounded-lg p-3 border", targetTopActual >= tTopScorerGoals ? "bg-emerald-500/5 border-emerald-500/30" : "bg-rose-500/5 border-rose-500/30")}>
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs text-gray-400">Top League Scorer Target:</span>
                        <span className="text-sm font-bold text-emerald-400 ml-2">{fhTopName}</span>
                      </div>
                      <div className="flex items-center gap-2 text-right">
                        <div>
                          <span className="text-lg font-bold text-white">{targetTopActual}</span>
                          <span className="text-xs text-gray-500 ml-1">goals</span>
                          <span className="text-[10px] text-gray-600 block">Target: {tTopScorerGoals}</span>
                        </div>
                        {targetTopActual >= tTopScorerGoals
                          ? <Check className="w-5 h-5 text-emerald-400" />
                          : <X className="w-5 h-5 text-rose-400" />}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          }

          // Mid-season projection (original behaviour)
          const projGoals = Math.round(leagueGoals / leaguePlayed * estimatedLeagueTotal);
          const projAssists = Math.round(leagueAssists / leaguePlayed * estimatedLeagueTotal);
          const projPoints = Math.round(points / leaguePlayed * estimatedLeagueTotal);
          const projWins = Math.round(wins / leaguePlayed * estimatedLeagueTotal);
          const projTopScorerGoals = topScorerName ? Math.round(topScorerGoals / leaguePlayed * estimatedLeagueTotal) : 0;

          if (remainingMatches === 0) return null;
          return (
            <div id="section-projection" style={sectionStyle('section-projection')} className="bg-[#12121c] rounded-2xl border border-gray-800 p-3 sm:p-5 shadow-lg shadow-black/30">
              <h2 className="text-lg font-bold mb-2 flex items-center gap-2 text-white">
                <Eye className="w-5 h-5" style={{ color: theme.primary }} />
                League Projection
              </h2>
              <p className="text-[10px] text-gray-500 mb-4">Based on {leaguePlayed} league matches played ({remainingMatches} remaining out of {estimatedLeagueTotal}). Cup and European competitions are excluded.</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { label: 'Proj. Points', current: points, projected: projPoints, explanation: `You earned ${points} points in ${leaguePlayed} matches (${(points / leaguePlayed).toFixed(1)} per match). At this rate, you'll finish with ${projPoints} points after ${estimatedLeagueTotal} matches.` },
                  { label: 'Proj. Wins', current: wins, projected: projWins, explanation: `You won ${wins} out of ${leaguePlayed} league matches (${(wins / leaguePlayed * 100).toFixed(0)}% win rate). At this pace, you'll end the season with ${projWins} wins.` },
                  { label: 'Proj. Goals', current: leagueGoals, projected: projGoals, explanation: `You scored ${leagueGoals} goals in ${leaguePlayed} league matches (${(leagueGoals / leaguePlayed).toFixed(1)} per match). Projected total: ${projGoals} goals.` },
                  { label: 'Proj. Assists', current: leagueAssists, projected: projAssists, explanation: `Your players recorded ${leagueAssists} assists in ${leaguePlayed} league matches (${(leagueAssists / leaguePlayed).toFixed(1)} per match). Projected total: ${projAssists} assists.` },
                ].map(p => (
                  <div key={p.label} className="bg-[#0a0a15] rounded-lg p-3 text-center border border-gray-800/30 cursor-pointer hover:border-gray-600/50 transition-colors group relative"
                    onClick={() => {
                      const el = document.getElementById(`proj-tip-${p.label}`);
                      if (el) el.classList.toggle('hidden');
                    }}>
                    <div className="text-[9px] text-gray-500 uppercase tracking-wider">{p.label}</div>
                    <div className="text-xl font-bold text-white">{p.projected}</div>
                    <div className="text-[10px] text-gray-600">Currently: {p.current}</div>
                    <div id={`proj-tip-${p.label}`} className="hidden mt-2 text-[10px] text-gray-400 text-left leading-relaxed border-t border-gray-800 pt-2">{p.explanation}</div>
                  </div>
                ))}
              </div>
              {topScorerName && (
                <div className="mt-3 bg-[#0a0a15] rounded-lg p-3 border border-gray-800/30 cursor-pointer hover:border-gray-600/50 transition-colors"
                  onClick={() => {
                    const el = document.getElementById('proj-tip-topscorer');
                    if (el) el.classList.toggle('hidden');
                  }}>
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs text-gray-400">Top League Scorer Projection:</span>
                      <span className="text-sm font-bold text-emerald-400 ml-2">{topScorerName}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-lg font-bold text-white">{projTopScorerGoals}</span>
                      <span className="text-xs text-gray-500 ml-1">goals</span>
                      <span className="text-[10px] text-gray-600 block">Currently: {topScorerGoals}</span>
                    </div>
                  </div>
                  <div id="proj-tip-topscorer" className="hidden mt-2 text-[10px] text-gray-400 leading-relaxed border-t border-gray-800 pt-2">
                    {topScorerName} scored {topScorerGoals} league goals in {leaguePlayed} matches ({(topScorerGoals / leaguePlayed).toFixed(2)} per match). At this rate, they'll finish the season with {projTopScorerGoals} goals.
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Option 10: Season Timeline */}
        {matches.length > 0 && matches.some(m => m.match_date) && (() => {
          const timelineMatches = [...matches].filter(m => m.match_date).sort((a, b) => a.match_date.localeCompare(b.match_date));
          if (timelineMatches.length === 0) return null;
          let cumulativeForm = 0;
          const timelineData = timelineMatches.map((m, i) => {
            const result = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
            cumulativeForm += result === 'W' ? 1 : result === 'L' ? -1 : 0;
            return { ...m, result, cumulativeForm, matchNum: i + 1 };
          });
          return (
            <div id="section-timeline" style={sectionStyle('section-timeline')} className="bg-[#12121c] rounded-2xl border border-gray-800 p-3 sm:p-5 shadow-lg shadow-black/30">
              <h2 className="text-lg font-bold mb-4 flex items-center gap-2 text-white">
                <Timer className="w-5 h-5" style={{ color: theme.primary }} />
                Season Timeline
              </h2>
              <div className="h-40 mb-4">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={timelineData} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                    <XAxis dataKey="matchNum" tick={{ fill: chartAxisFill, fontSize: 9 }} tickLine={false} axisLine={false} label={{ value: 'Match #', fill: chartAxisFill, fontSize: 10, position: 'insideBottom', offset: -5 }} />
                    <YAxis tick={{ fill: chartAxisFill, fontSize: 10 }} tickLine={false} axisLine={false} />
                    <ReferenceLine y={0} stroke="#4b5563" strokeDasharray="3 3" />
                    <RechartsTooltip
                      contentStyle={{ ...chartTooltipStyle, fontSize: 12 }}
                      content={({ active, payload }: any) => {
                        if (!active || !payload?.[0]) return null;
                        const d = payload[0].payload;
                        const formColor = d.cumulativeForm > 0 ? '#34d399' : d.cumulativeForm < 0 ? '#fb7185' : '#6b7280';
                        return (
                          <div className="bg-[#1a1a2e] border border-gray-700 rounded-lg p-2 text-xs">
                            <div className="font-bold text-white">{d.opponent} ({d.result})</div>
                            <div className="text-gray-400">{d.goals_for}-{d.goals_against} · {d.competition}</div>
                            <div className="text-gray-500">{d.match_date}</div>
                            <div style={{ color: formColor }} className="font-bold">Form: {d.cumulativeForm > 0 ? '+' : ''}{d.cumulativeForm}</div>
                          </div>
                        );
                      }}
                    />
                    <Line type="monotone" dataKey="cumulativeForm" stroke={theme.primary} strokeWidth={2} dot={(props: any) => {
                      const { cx, cy, payload } = props;
                      const fill = payload.result === 'W' ? '#34d399' : payload.result === 'L' ? '#fb7185' : '#6b7280';
                      return <circle key={payload.matchNum} cx={cx} cy={cy} r={3} fill={fill} stroke="none" />;
                    }} name="Form" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              {/* Trophy markers */}
              {seasonTrophies.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {seasonTrophies.map((t: any) => {
                    const isWinner = t.result === 'winner' || t.result === 'position-1';
                    const position = t.result.startsWith('position-') ? t.result.split('-')[1] : null;
                    return (
                      <div key={t.id} className={cn(
                        "text-xs px-2 py-1 rounded-lg border flex items-center gap-1.5",
                        isWinner ? 'bg-amber-500/10 border-amber-500/30 text-amber-400' : 'bg-gray-800/50 border-gray-700 text-gray-400'
                      )}>
                        {isWinner ? <Trophy className="w-3.5 h-3.5" /> : <Medal className="w-3.5 h-3.5" />}
                        {t.competition}
                        {position && !isWinner && <span className="text-[10px]">#{position}</span>}
                        {!position && !isWinner && t.result && <span className="text-[10px]">{CUP_RESULT_LABEL[t.result] || t.result.replace(/-/g, ' ')}</span>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {/* Rival Manager Widget */}
        {seasonManagers.length > 0 && (() => {
          const bestManager = seasonManagers[0];
          if (!bestManager || bestManager.allTime.total < 2) return null;
          // Compute extra stats from matches for this manager
          const mgrMatches = matches.filter(m => m.opponent_manager === bestManager.name);
          const mgrGF = mgrMatches.reduce((a, m) => a + m.goals_for, 0);
          const mgrGA = mgrMatches.reduce((a, m) => a + m.goals_against, 0);
          const mgrFormations: Record<string, number> = {};
          mgrMatches.forEach(m => { if (m.opponent_formation) mgrFormations[m.opponent_formation] = (mgrFormations[m.opponent_formation] || 0) + 1; });
          const topFormation = Object.entries(mgrFormations).sort((a, b) => b[1] - a[1])[0] || null;
          const mgrBiggestWin = mgrMatches.filter(m => m.goals_for > m.goals_against).sort((a, b) => (b.goals_for - b.goals_against) - (a.goals_for - a.goals_against))[0] || null;
          const mgrBiggestLoss = mgrMatches.filter(m => m.goals_for < m.goals_against).sort((a, b) => (a.goals_for - a.goals_against) - (b.goals_for - b.goals_against))[0] || null;
          return (
            <div id="section-rival-manager" style={sectionStyle('section-rival-manager')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
              <div className="px-5 py-3 border-b border-gray-800 flex items-center gap-2">
                <UserCircle className="w-5 h-5" style={{ color: theme.primary }} />
                <h2 className="text-lg font-bold text-white">Top Rival Manager</h2>
              </div>
              <div className="p-4 sm:p-5">
                <div
                  className="flex flex-col sm:flex-row items-center gap-4 cursor-pointer hover:bg-gray-800/20 rounded-xl p-2 -m-2 transition-colors"
                  onClick={() => setSelectedManager(bestManager.name)}
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className="w-12 h-12 rounded-full flex items-center justify-center text-lg font-bold text-white" style={{ backgroundColor: theme.primary + '40' }}>
                      {bestManager.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-lg font-bold text-white">{bestManager.name}</p>
                      <p className="text-xs text-gray-500">{bestManager.allTime.teams.join(', ')}</p>
                      <p className="text-xs text-gray-400 mt-0.5">{bestManager.allTime.total} matches</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <div className="text-center px-3">
                      <p className="text-xs text-gray-500 mb-0.5">My Record</p>
                      <div className="flex items-center gap-1.5">
                        <span className="text-emerald-400 font-bold">{bestManager.allTime.wins}W</span>
                        <span className="text-gray-400">-</span>
                        <span className="text-gray-300 font-bold">{bestManager.allTime.draws}D</span>
                        <span className="text-gray-400">-</span>
                        <span className="text-rose-400 font-bold">{bestManager.allTime.losses}L</span>
                      </div>
                    </div>
                    <div className="text-center px-3 border-l border-gray-700">
                      <p className="text-xs text-gray-500 mb-0.5">This Season</p>
                      <div className="flex items-center gap-1.5">
                        <span className="text-emerald-400 font-bold">{bestManager.season.wins}W</span>
                        <span className="text-gray-400">-</span>
                        <span className="text-gray-300 font-bold">{bestManager.season.draws}D</span>
                        <span className="text-gray-400">-</span>
                        <span className="text-rose-400 font-bold">{bestManager.season.losses}L</span>
                      </div>
                    </div>
                  </div>
                </div>
                {/* Manager Extra Stats */}
                {mgrMatches.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                      <div className="text-[9px] text-gray-500 uppercase">Goals For</div>
                      <div className="text-sm font-bold text-white">{mgrGF}</div>
                      <div className="text-[9px] text-gray-600">{(mgrGF / mgrMatches.length).toFixed(1)}/match</div>
                    </div>
                    <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                      <div className="text-[9px] text-gray-500 uppercase">Goals Against</div>
                      <div className="text-sm font-bold text-white">{mgrGA}</div>
                      <div className="text-[9px] text-gray-600">{(mgrGA / mgrMatches.length).toFixed(1)}/match</div>
                    </div>
                    {topFormation && (
                      <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                        <div className="text-[9px] text-gray-500 uppercase">Fav. Formation</div>
                        <div className="text-sm font-bold text-white">{topFormation[0]}</div>
                        <div className="text-[9px] text-gray-600">{topFormation[1]}x used</div>
                      </div>
                    )}
                    <div className="bg-[#0a0a15] rounded-lg p-2 text-center border border-gray-800/30">
                      <div className="text-[9px] text-gray-500 uppercase">Win Rate</div>
                      <div className={cn("text-sm font-bold", bestManager.allTime.wins / bestManager.allTime.total >= 0.5 ? 'text-emerald-400' : 'text-rose-400')}>
                        {(bestManager.allTime.wins / bestManager.allTime.total * 100).toFixed(0)}%
                      </div>
                    </div>
                  </div>
                )}
                {(mgrBiggestWin || mgrBiggestLoss) && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {mgrBiggestWin && (
                      <div className="bg-emerald-500/10 rounded-lg px-3 py-1.5 border border-emerald-800/30 cursor-pointer hover:brightness-110" onClick={() => setViewingMatchId(mgrBiggestWin.id)}>
                        <span className="text-[9px] text-emerald-500 uppercase">Best </span>
                        <span className="text-xs font-bold text-emerald-400">{mgrBiggestWin.goals_for}-{mgrBiggestWin.goals_against}</span>
                        <span className="text-[9px] text-gray-500 ml-1">vs {mgrBiggestWin.opponent}</span>
                      </div>
                    )}
                    {mgrBiggestLoss && (
                      <div className="bg-rose-500/10 rounded-lg px-3 py-1.5 border border-rose-800/30 cursor-pointer hover:brightness-110" onClick={() => setViewingMatchId(mgrBiggestLoss.id)}>
                        <span className="text-[9px] text-rose-500 uppercase">Worst </span>
                        <span className="text-xs font-bold text-rose-400">{mgrBiggestLoss.goals_for}-{mgrBiggestLoss.goals_against}</span>
                        <span className="text-[9px] text-gray-500 ml-1">vs {mgrBiggestLoss.opponent}</span>
                      </div>
                    )}
                  </div>
                )}
                {seasonManagers.length > 1 && (
                  <div className="mt-4 pt-3 border-t border-gray-800">
                    <button
                      className="flex items-center gap-1 text-xs text-gray-500 uppercase tracking-wider hover:text-gray-300 transition-colors"
                      onClick={() => { setShowOtherManagers(!showOtherManagers); setExpandedOtherManager(null); }}
                    >
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showOtherManagers ? 'rotate-180' : ''}`} />
                      Other Managers ({seasonManagers.length - 1})
                    </button>
                    {showOtherManagers && (
                      <div className="space-y-1 mt-2">
                        {seasonManagers.slice(1).map(mgr => {
                          const isExpanded = expandedOtherManager === mgr.name;
                          const mgrMatches = isExpanded ? matches.filter(m => m.opponent_manager === mgr.name) : [];
                          return (
                            <div key={mgr.name}>
                              <button
                                className={`w-full px-3 py-2 rounded-lg text-xs font-medium border transition-colors text-left flex items-center justify-between ${isExpanded ? 'bg-gray-700/50 border-gray-600/50 text-white' : 'bg-gray-800/50 border-gray-700/30 text-gray-300 hover:bg-gray-700/50 hover:text-white'}`}
                                onClick={() => setExpandedOtherManager(isExpanded ? null : mgr.name)}
                              >
                                <span>
                                  {mgr.name} <span className="text-gray-500 ml-1">({mgr.allTime.total})</span>
                                  <span className="ml-2">
                                    <span className="text-emerald-400">{mgr.allTime.wins}W</span>
                                    <span className="text-gray-500">-</span>
                                    <span className="text-gray-300">{mgr.allTime.draws}D</span>
                                    <span className="text-gray-500">-</span>
                                    <span className="text-rose-400">{mgr.allTime.losses}L</span>
                                  </span>
                                </span>
                                <ChevronDown className={`w-3.5 h-3.5 text-gray-500 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                              </button>
                              {isExpanded && mgrMatches.length > 0 && (
                                <div className="mt-1 ml-2 bg-gray-800/30 rounded-lg border border-gray-700/20 divide-y divide-gray-800/50">
                                  {mgrMatches.map(m => {
                                    const result = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                                    const resultColor = result === 'W' ? 'text-emerald-400 bg-emerald-500/15 border-emerald-500/20' : result === 'L' ? 'text-rose-400 bg-rose-500/15 border-rose-500/20' : 'text-gray-400 bg-gray-700/50 border-gray-600/30';
                                    return (
                                      <button
                                        key={m.id}
                                        className="w-full px-3 py-2 flex items-center gap-2 text-left hover:bg-gray-700/30 transition-colors"
                                        onClick={() => setViewingMatchId(m.id)}
                                      >
                                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border flex-shrink-0 ${resultColor}`}>{result}</span>
                                        <span className="text-xs text-gray-500 w-16 flex-shrink-0">{m.match_date ? new Date(m.match_date + 'T00:00:00').toLocaleDateString('en-GB') : '—'}</span>
                                        <span className="font-bold text-xs flex-shrink-0" style={{ color: theme.primary }}>{m.goals_for}–{m.goals_against}</span>
                                        <span className="text-xs text-gray-300 truncate hover:text-white hover:underline cursor-pointer" onClick={(e) => { e.stopPropagation(); fetchOpponentH2H(m.opponent); }}>{m.opponent}</span>
                                        <span className={cn("text-[10px] flex-shrink-0 ml-auto", getCompetitionTheme(m.competition).color)}>{m.competition}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              {isExpanded && mgrMatches.length === 0 && (
                                <p className="text-xs text-gray-600 ml-2 mt-1 px-3 py-1">No matches in this season</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Rival Teams (Season) */}
        {matches.length > 0 && (() => {
          // Build opponent stats from current season matches
          const oppMap: Record<string, { name: string; w: number; d: number; l: number; gf: number; ga: number; matches: number }> = {};
          matches.forEach(m => {
            if (!oppMap[m.opponent]) oppMap[m.opponent] = { name: m.opponent, w: 0, d: 0, l: 0, gf: 0, ga: 0, matches: 0 };
            oppMap[m.opponent].matches++;
            oppMap[m.opponent].gf += m.goals_for;
            oppMap[m.opponent].ga += m.goals_against;
            if (m.goals_for > m.goals_against) oppMap[m.opponent].w++;
            else if (m.goals_for === m.goals_against) oppMap[m.opponent].d++;
            else oppMap[m.opponent].l++;
          });
          const seasonOpponents = Object.values(oppMap).filter(o => o.matches >= 4).sort((a, b) => {
            // Sort by matches played first, then by loss rate
            if (b.matches !== a.matches) return b.matches - a.matches;
            const aLossRate = a.l / a.matches;
            const bLossRate = b.l / b.matches;
            return bLossRate - aLossRate;
          });
          if (seasonOpponents.length === 0) return null;
          return (
            <div id="section-rival-teams" style={sectionStyle('section-rival-teams')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
              <div className="px-5 py-3 border-b border-gray-800 flex items-center gap-2">
                <Swords className="w-5 h-5 text-rose-400" />
                <h3 className="text-lg font-bold text-white">Season Rivals</h3>
                <span className="text-[10px] text-gray-500 ml-auto">{seasonOpponents.length} opponents (4+ matches)</span>
              </div>
              <div className="divide-y divide-gray-800/50">
                {seasonOpponents.slice(0, 5).map((o, idx) => {
                  const winRate = o.matches > 0 ? (o.w / o.matches * 100).toFixed(0) : '0';
                  const rColor = Number(winRate) >= 60 ? 'text-emerald-400' : Number(winRate) >= 40 ? 'text-amber-400' : 'text-rose-400';
                  return (
                    <div key={o.name} className="px-4 py-2.5 hover:bg-gray-800/30 transition-colors cursor-pointer" onClick={() => fetchOpponentH2H(o.name)}>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-gray-600 font-mono text-xs w-4">{idx + 1}.</span>
                          <span className="text-sm font-medium text-gray-200">{o.name}</span>
                          <span className="text-[10px] text-gray-600">{o.matches}P</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1 text-[10px]">
                            <span className="text-emerald-400">{o.w}W</span>
                            <span className="text-gray-400">{o.d}D</span>
                            <span className="text-rose-400">{o.l}L</span>
                          </div>
                          <span className={cn("text-xs font-bold", rColor)}>{winRate}%</span>
                          <span className="text-[9px] text-gray-600">{o.gf}:{o.ga}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {showAllRivals && seasonOpponents.slice(5).map((o, idx) => {
                  const winRate = o.matches > 0 ? (o.w / o.matches * 100).toFixed(0) : '0';
                  const rColor = Number(winRate) >= 60 ? 'text-emerald-400' : Number(winRate) >= 40 ? 'text-amber-400' : 'text-rose-400';
                  return (
                    <div key={o.name} className="px-4 py-2.5 hover:bg-gray-800/30 transition-colors cursor-pointer" onClick={() => fetchOpponentH2H(o.name)}>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-gray-600 font-mono text-xs w-4">{idx + 6}.</span>
                          <span className="text-sm font-medium text-gray-200">{o.name}</span>
                          <span className="text-[10px] text-gray-600">{o.matches}P</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1 text-[10px]">
                            <span className="text-emerald-400">{o.w}W</span>
                            <span className="text-gray-400">{o.d}D</span>
                            <span className="text-rose-400">{o.l}L</span>
                          </div>
                          <span className={cn("text-xs font-bold", rColor)}>{winRate}%</span>
                          <span className="text-[9px] text-gray-600">{o.gf}:{o.ga}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {seasonOpponents.length > 5 && (
                  <button onClick={() => setShowAllRivals(!showAllRivals)} className="w-full p-3 text-sm font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1 border-t border-gray-800" style={{ color: theme.primary }}>
                    <ChevronDown className={cn("w-4 h-4 transition-transform", showAllRivals && "rotate-180")} /> {showAllRivals ? 'Show Less' : `View All ${seasonOpponents.length} Rivals`}
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* Clutch Players (Season) */}
        {clutchData && selectedSeason && (clutchData.clutchPlayers?.length > 0 || clutchData.lateGoals?.length > 0) && (
          <div id="section-clutch-players" style={sectionStyle('section-clutch-players')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
            <div className="px-5 py-3 border-b border-gray-800 flex items-center gap-2">
              <Zap className="w-5 h-5 text-amber-400" />
              <h3 className="text-lg font-bold text-white">Clutch Players</h3>
            </div>
            <div className="p-4">
              <div className="flex gap-1 mb-3 overflow-x-auto">
                {([['overview', 'Top Clutch'], ['late', 'Late Goals (80+)'], ['winning', 'Winning Goals'], ['bigGame', 'Big Games']] as const).map(([key, label]) => (
                  <button key={key} onClick={() => setClutchTab(key)}
                    className={cn("px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors",
                      clutchTab === key ? 'text-white border' : 'text-gray-500 hover:text-gray-300'
                    )} style={clutchTab === key ? { backgroundColor: theme.primary + '20', borderColor: theme.primary + '40', color: theme.primary } : {}}>{label}</button>
                ))}
              </div>
              <div className="divide-y divide-gray-800/50">
                {clutchTab === 'overview' && clutchData.clutchPlayers?.slice(0, showAllClutchSeason ? undefined : 5).map((p: any, i: number) => {
                  const isExp = expandedClutchPlayer === `overview-${p.name}`;
                  // Gather all details from sub-categories
                  const late = clutchData.lateGoals?.find((x: any) => x.name === p.name);
                  const winning = clutchData.winningGoals?.find((x: any) => x.name === p.name);
                  const bigGame = clutchData.bigGamePlayers?.find((x: any) => x.name === p.name);
                  const allDetails = [...(late?.details || []), ...(winning?.details || []), ...(bigGame?.details || [])];
                  return (
                  <div key={p.name}>
                    <div className="flex items-center justify-between py-2.5 px-1 cursor-pointer hover:bg-gray-800/30 rounded transition-colors" onClick={() => setExpandedClutchPlayer(isExp ? null : `overview-${p.name}`)}>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-600 font-mono text-xs w-4">{i + 1}.</span>
                        <span className="text-sm font-medium text-gray-200" style={{ color: i === 0 ? theme.primary : undefined }}>{p.name}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px]">
                        {p.lateGoals > 0 && <span className="px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-400 border border-purple-500/20">{p.lateGoals} late</span>}
                        {p.winningGoals > 0 && <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/20">{p.winningGoals} winners</span>}
                        {p.bigGameGoals > 0 && <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-400 border border-cyan-500/20">{p.bigGameGoals} big game</span>}
                        <span className="font-bold text-white text-sm ml-1">{p.clutchScore}</span>
                        <ChevronDown className={cn("w-3.5 h-3.5 text-gray-600 transition-transform", isExp && "rotate-180")} />
                      </div>
                    </div>
                    {isExp && allDetails.length > 0 && (
                      <div className="ml-6 mb-2 bg-[#0a0a15] rounded-lg border border-gray-800/30 divide-y divide-gray-800/30 max-h-48 overflow-y-auto">
                        {allDetails.map((d: any, di: number) => (
                          <div key={di} className="flex items-center justify-between px-3 py-1.5 text-[10px]">
                            <span className="text-gray-400">{d.minute ? `${d.minute}'` : ''}</span>
                            <span className="text-gray-300">{d.opponent}</span>
                            <span className="text-gray-500">{d.score}</span>
                            <span className={cn("font-medium", d.competition?.includes('Cup') || d.competition?.includes('Champions') ? 'text-cyan-400' : 'text-gray-500')}>{d.competition}</span>
                            <span className="text-gray-600">{d.match_date ? new Date(d.match_date + 'T00:00:00').toLocaleDateString('en-GB') : ''}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  );
                })}
                {clutchTab === 'late' && clutchData.lateGoals?.slice(0, showAllClutchSeason ? undefined : 5).map((p: any, i: number) => {
                  const isExp = expandedClutchPlayer === `late-${p.name}`;
                  return (
                  <div key={p.name}>
                    <div className="flex items-center justify-between py-2.5 px-1 cursor-pointer hover:bg-gray-800/30 rounded transition-colors" onClick={() => setExpandedClutchPlayer(isExp ? null : `late-${p.name}`)}>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-600 font-mono text-xs w-4">{i + 1}.</span>
                        <span className="text-sm font-medium text-gray-200">{p.name}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-purple-400">{p.goals}</span>
                        <span className="text-[10px] text-gray-500">{p.matches} matches</span>
                        <ChevronDown className={cn("w-3.5 h-3.5 text-gray-600 transition-transform", isExp && "rotate-180")} />
                      </div>
                    </div>
                    {isExp && p.details?.length > 0 && (
                      <div className="ml-6 mb-2 bg-[#0a0a15] rounded-lg border border-gray-800/30 divide-y divide-gray-800/30 max-h-48 overflow-y-auto">
                        {p.details.map((d: any, di: number) => (
                          <div key={di} className="flex items-center justify-between px-3 py-1.5 text-[10px]">
                            <span className="text-purple-400 font-bold">{d.minute}'</span>
                            <span className="text-gray-300">{d.opponent}</span>
                            <span className="text-gray-500">{d.score}</span>
                            <span className="text-gray-600">{d.match_date ? new Date(d.match_date + 'T00:00:00').toLocaleDateString('en-GB') : ''}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  );
                })}
                {clutchTab === 'winning' && clutchData.winningGoals?.slice(0, showAllClutchSeason ? undefined : 5).map((p: any, i: number) => {
                  const isExp = expandedClutchPlayer === `winning-${p.name}`;
                  return (
                  <div key={p.name}>
                    <div className="flex items-center justify-between py-2.5 px-1 cursor-pointer hover:bg-gray-800/30 rounded transition-colors" onClick={() => setExpandedClutchPlayer(isExp ? null : `winning-${p.name}`)}>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-600 font-mono text-xs w-4">{i + 1}.</span>
                        <span className="text-sm font-medium text-gray-200">{p.name}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-amber-400">{p.goals} winners</span>
                        <ChevronDown className={cn("w-3.5 h-3.5 text-gray-600 transition-transform", isExp && "rotate-180")} />
                      </div>
                    </div>
                    {isExp && p.details?.length > 0 && (
                      <div className="ml-6 mb-2 bg-[#0a0a15] rounded-lg border border-gray-800/30 divide-y divide-gray-800/30 max-h-48 overflow-y-auto">
                        {p.details.map((d: any, di: number) => (
                          <div key={di} className="flex items-center justify-between px-3 py-1.5 text-[10px]">
                            <span className="text-amber-400 font-bold">{d.minute ? `${d.minute}'` : ''}</span>
                            <span className="text-gray-300">{d.opponent}</span>
                            <span className="text-gray-500">{d.score}</span>
                            <span className="text-gray-600">{d.match_date ? new Date(d.match_date + 'T00:00:00').toLocaleDateString('en-GB') : ''}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  );
                })}
                {clutchTab === 'bigGame' && clutchData.bigGamePlayers?.slice(0, showAllClutchSeason ? undefined : 5).map((p: any, i: number) => {
                  const isExp = expandedClutchPlayer === `bigGame-${p.name}`;
                  return (
                  <div key={p.name}>
                    <div className="flex items-center justify-between py-2.5 px-1 cursor-pointer hover:bg-gray-800/30 rounded transition-colors" onClick={() => setExpandedClutchPlayer(isExp ? null : `bigGame-${p.name}`)}>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-600 font-mono text-xs w-4">{i + 1}.</span>
                        <span className="text-sm font-medium text-gray-200">{p.name}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px]">
                        <span className="text-cyan-400">{p.goals}G</span>
                        <span className="text-blue-400">{p.assists}A</span>
                        <span className="text-gray-500">{p.matches} matches</span>
                        <ChevronDown className={cn("w-3.5 h-3.5 text-gray-600 transition-transform", isExp && "rotate-180")} />
                      </div>
                    </div>
                    {isExp && p.details?.length > 0 && (
                      <div className="ml-6 mb-2 bg-[#0a0a15] rounded-lg border border-gray-800/30 divide-y divide-gray-800/30 max-h-48 overflow-y-auto">
                        {p.details.map((d: any, di: number) => (
                          <div key={di} className="flex items-center justify-between px-3 py-1.5 text-[10px]">
                            <span className="text-cyan-400 font-bold">{d.minute ? `${d.minute}'` : ''}</span>
                            <span className="text-gray-300">{d.opponent}</span>
                            <span className="text-gray-500">{d.score}</span>
                            <span className="text-gray-500">{d.competition}</span>
                            <span className="text-gray-600">{d.match_date ? new Date(d.match_date + 'T00:00:00').toLocaleDateString('en-GB') : ''}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  );
                })}
                {!showAllClutchSeason && (() => {
                  const currentList = clutchTab === 'overview' ? clutchData.clutchPlayers : clutchTab === 'late' ? clutchData.lateGoals : clutchTab === 'winning' ? clutchData.winningGoals : clutchData.bigGamePlayers;
                  return currentList?.length > 5 ? (
                    <button onClick={() => setShowAllClutchSeason(true)} className="w-full p-2.5 text-sm font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1" style={{ color: theme.primary }}>
                      <ChevronDown className="w-4 h-4" /> View All {currentList.length}
                    </button>
                  ) : null;
                })()}
                {((clutchTab === 'overview' && !clutchData.clutchPlayers?.length) ||
                  (clutchTab === 'late' && !clutchData.lateGoals?.length) ||
                  (clutchTab === 'winning' && !clutchData.winningGoals?.length) ||
                  (clutchTab === 'bigGame' && !clutchData.bigGamePlayers?.length)) && (
                  <p className="py-4 text-center text-sm text-gray-600">No data for this category</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Player Appearances Section */}
        {playerStats.length > 0 && (() => {
          const sortedByApps = [...playerStats].sort((a, b) => b.matches_played - a.matches_played);
          const displayedApps = sortedByApps.slice(0, 5);

          // Build monthly appearance data
          const monthlyData: Record<string, { label: string; players: Record<string, number> }> = {};
          matches.forEach(m => {
            if (!m.match_date) return;
            const ym = m.match_date.slice(0, 7); // "YYYY-MM"
            if (!monthlyData[ym]) {
              const [y, mo] = ym.split('-');
              const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
              monthlyData[ym] = { label: `${monthNames[parseInt(mo) - 1]} ${y}`, players: {} };
            }
            (m.player_stats || []).forEach(ps => {
              monthlyData[ym].players[ps.name] = (monthlyData[ym].players[ps.name] || 0) + 1;
            });
          });
          const sortedMonths = Object.keys(monthlyData).sort();

          return (
            <div id="section-appearances" style={sectionStyle('section-appearances')} className="bg-[#12121c] rounded-2xl border border-gray-800 overflow-hidden shadow-lg shadow-black/30">
              <div className="px-5 py-3 border-b border-gray-800 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Users className="w-5 h-5" style={{ color: theme.primary }} />
                  <h3 className="text-lg font-bold text-white">Player Appearances</h3>
                </span>
                <div className="flex items-center gap-2">
                  <div className="flex rounded-lg overflow-hidden border border-gray-700">
                    <button
                      onClick={() => setShowAppearancesByMonth(false)}
                      className={cn("px-2 py-1 text-xs font-medium transition-colors", !showAppearancesByMonth ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-300')}
                    >
                      Total
                    </button>
                    <button
                      onClick={() => setShowAppearancesByMonth(true)}
                      className={cn("px-2 py-1 text-xs font-medium transition-colors", showAppearancesByMonth ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-300')}
                    >
                      By Month
                    </button>
                  </div>
                  <span className="text-xs font-normal text-gray-500 bg-gray-800 px-2 py-1 rounded-full">
                    {sortedByApps.length}
                  </span>
                </div>
              </div>
              <div>
                {!showAppearancesByMonth ? (
                  <>
                    <div className="divide-y divide-gray-800/80">
                      {displayedApps.map((player, index) => {
                        return (
                          <div key={player.id} className="flex items-center justify-between px-4 py-3 hover:bg-gray-800/40 transition-colors">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="text-gray-600 font-mono text-sm w-5 flex-shrink-0">{index + 1}.</span>
                              <button
                                className="font-medium text-gray-200 hover:underline transition-colors text-left truncate"
                                onMouseEnter={e => (e.currentTarget.style.color = theme.primary)}
                                onMouseLeave={e => (e.currentTarget.style.color = '')}
                                onClick={() => handlePlayerClick(player)}
                              >
                                {player.name}
                              </button>
                            </div>
                            <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
                              {player.goals > 0 && (
                                <span className="text-xs font-semibold text-emerald-400 bg-emerald-500/15 px-2 py-0.5 rounded-full border border-emerald-500/20 hidden sm:inline">
                                  {player.goals} {player.goals === 1 ? 'goal' : 'goals'}
                                </span>
                              )}
                              {player.assists > 0 && (
                                <span className="text-xs font-semibold text-blue-400 bg-blue-500/15 px-2 py-0.5 rounded-full border border-blue-500/20 hidden sm:inline">
                                  {player.assists} {player.assists === 1 ? 'assist' : 'assists'}
                                </span>
                              )}
                              <div className="text-right w-14 sm:w-16">
                                <span className="font-bold text-base sm:text-lg text-white">{player.matches_played}</span>
                                <span className="text-xs text-gray-500 ml-1">apps</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {sortedByApps.length > 5 && (
                      <button
                        onClick={() => setShowAllAppearances(true)}
                        className="w-full p-3 text-sm font-medium hover:bg-gray-800/40 transition-colors flex items-center justify-center gap-1 border-t border-gray-800"
                        style={{ color: theme.primary }}
                      >
                        <ChevronDown className="w-4 h-4" /> View All {sortedByApps.length} Players
                      </button>
                    )}
                  </>
                ) : (
                  <div className="divide-y divide-gray-800/80 max-h-[500px] overflow-y-auto">
                    {sortedMonths.map(ym => {
                      const data = monthlyData[ym];
                      const playerEntries = Object.entries(data.players).sort((a, b) => b[1] - a[1]);
                      const totalMatchesInMonth = matches.filter(m => m.match_date?.startsWith(ym)).length;
                      return (
                        <div key={ym} className="px-4 py-3">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-sm font-semibold text-white">{data.label}</span>
                            <span className="text-xs text-gray-500">{totalMatchesInMonth} {totalMatchesInMonth === 1 ? 'match' : 'matches'}</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {playerEntries.map(([name, count]) => (
                              <button
                                key={name}
                                className="text-[11px] px-2 py-1 rounded-md bg-gray-800/50 border border-gray-700/30 text-gray-300 hover:bg-gray-700/50 hover:text-white transition-colors"
                                onClick={() => {
                                  const player = playerStats.find(p => p.name === name);
                                  if (player) handlePlayerClick(player);
                                }}
                              >
                                {name} <span className="font-bold" style={{ color: theme.primary }}>{count}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Upload Section at the bottom */}
        <div
          id="section-upload"
          style={sectionStyle('section-upload')}
          className={`bg-[#12121c] rounded-2xl border-2 overflow-hidden shadow-lg shadow-black/30 transition-colors ${isDraggingOver ? 'border-emerald-500 bg-emerald-500/5' : 'border-gray-800'}`}
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onPaste={handlePaste}
        >
          <div className="p-4 sm:p-5 border-b border-gray-800" style={{ backgroundColor: theme.primary + '10' }}>
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Upload className="w-5 h-5" style={{ color: theme.primary }} />
              Upload Match Stats
            </h2>
            <p className="text-xs sm:text-sm text-gray-400 mt-1">
              Upload, drag & drop, or paste (Ctrl+V) screenshots. Claude will extract them automatically.
            </p>
          </div>
          <div className="p-4 sm:p-5">
            <div className="space-y-4">
              {isDraggingOver && (
                <div className="flex items-center justify-center h-32 border-2 border-emerald-500 border-dashed rounded-lg bg-emerald-500/10">
                  <div className="text-center">
                    <Upload className="w-10 h-10 mx-auto mb-2 text-emerald-400" />
                    <p className="text-sm font-semibold text-emerald-400">Drop images here</p>
                  </div>
                </div>
              )}
              {!isDraggingOver && uploadImages.length > 0 ? (
                <div className="flex flex-wrap gap-4">
                  {uploadImages.map((img, idx) => (
                    <div key={idx} className="relative inline-block">
                      <img
                        src={img}
                        alt={`Uploaded stats ${idx + 1}`}
                        className="max-h-32 sm:max-h-48 rounded-md border border-gray-700 cursor-pointer hover:opacity-80 transition-opacity"
                        onClick={(e) => { e.stopPropagation(); setLightboxImage(img); }}
                      />
                      <button
                        onClick={() => setUploadImages(prev => prev.filter((_, i) => i !== idx))}
                        className="absolute -top-2 -right-2 bg-gray-800 rounded-full p-1 shadow-md border border-gray-600 hover:bg-gray-700 text-gray-300"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  {uploadImages.length < 20 && (
                    <div className="flex items-center justify-center w-24 h-24 sm:w-32 sm:h-32 gap-1">
                      <label className="flex flex-col items-center justify-center w-full h-full border-2 border-gray-700 border-dashed rounded-lg cursor-pointer bg-[#0f0f1a] hover:bg-gray-800/50 transition-colors">
                        <Plus className="w-5 h-5 text-gray-500" />
                        <span className="text-[10px] text-gray-600 mt-0.5">Gallery</span>
                        <input type="file" className="hidden" accept="image/*" multiple onChange={handleImageUpload} />
                      </label>
                      <label className="flex flex-col items-center justify-center w-full h-full border-2 border-gray-700 border-dashed rounded-lg cursor-pointer bg-[#0f0f1a] hover:bg-gray-800/50 transition-colors">
                        <Camera className="w-5 h-5 text-gray-500" />
                        <span className="text-[10px] text-gray-600 mt-0.5">Camera</span>
                        <input type="file" className="hidden" accept="image/*" capture="environment" onChange={handleImageUpload} />
                      </label>
                    </div>
                  )}
                </div>
              ) : !isDraggingOver && (
                <div className="flex items-center justify-center w-full gap-3">
                  <label className="flex flex-col items-center justify-center flex-1 h-32 border-2 border-gray-700 border-dashed rounded-lg cursor-pointer bg-[#0f0f1a] hover:bg-gray-800/50 transition-colors">
                    <div className="flex flex-col items-center justify-center pt-5 pb-6">
                      <ImageIcon className="w-8 h-8 mb-3 text-gray-500" />
                      <p className="mb-2 text-sm text-gray-400"><span className="font-semibold">Upload, drop, or paste</span></p>
                      <p className="text-xs text-gray-600">PNG, JPG up to 10MB</p>
                    </div>
                    <input type="file" className="hidden" accept="image/*" multiple onChange={handleImageUpload} />
                  </label>
                  <label className="flex flex-col items-center justify-center w-28 h-32 border-2 border-gray-700 border-dashed rounded-lg cursor-pointer bg-[#0f0f1a] hover:bg-gray-800/50 transition-colors">
                    <Camera className="w-8 h-8 mb-2 text-gray-500" />
                    <p className="text-sm text-gray-400 font-semibold">Camera</p>
                    <input type="file" className="hidden" accept="image/*" capture="environment" onChange={handleImageUpload} />
                  </label>
                  <button
                    onClick={() => setShowGoogleDriveModal(true)}
                    className="flex flex-col items-center justify-center w-28 h-32 border-2 border-gray-700 border-dashed rounded-lg cursor-pointer bg-[#0f0f1a] hover:bg-gray-800/50 transition-colors"
                  >
                    <svg className="w-8 h-8 mb-2" viewBox="0 0 87.3 78" xmlns="http://www.w3.org/2000/svg">
                      <path d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z" fill="#0066DA"/>
                      <path d="M43.65 25L29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0-1.2 4.5h27.5z" fill="#00AC47"/>
                      <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.85L73.55 76.8z" fill="#EA4335"/>
                      <path d="M43.65 25L57.4 1.2C56.05.4 54.5 0 52.85 0H34.4c-1.65 0-3.2.45-4.5 1.2L43.65 25z" fill="#00832D"/>
                      <path d="M59.85 53h-32.2L13.9 76.8c1.35.8 2.9 1.2 4.5 1.2h22.5c1.65 0 3.2-.45 4.5-1.2L59.85 53z" fill="#2684FC"/>
                      <path d="M73.4 26.5l-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25l16.2 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#FFBA00"/>
                    </svg>
                    <p className="text-sm text-gray-400 font-semibold">Drive</p>
                  </button>
                </div>
              )}

              <textarea
                className="w-full h-24 border border-gray-700 bg-[#0f0f1a] text-white rounded-lg p-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent resize-none placeholder-gray-500"
                placeholder="Or paste match stats here... e.g., 'Won 3-1 against Hapoel Tel Aviv in Ligat Ha'Al. Goals: David (2), Pierrot. Possession 60%...'"
                value={uploadText}
                onChange={(e) => setUploadText(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (!isUploading && (uploadText.trim() || uploadImages.length > 0) && selectedSeason) {
                      handleUploadStats();
                    }
                  }
                }}
              />
            </div>
            <div className="mt-4 flex flex-col items-end gap-2">
              {!selectedSeason && (
                <p className="text-sm text-rose-400">Please create and select a season first before uploading stats.</p>
              )}
              {uploadError && (
                <div className="w-full bg-rose-500/10 border border-rose-500/30 rounded-lg p-3 flex items-center justify-between gap-3">
                  <p className="text-sm text-rose-400 flex-1">{uploadError}</p>
                  <Button
                    onClick={() => { setUploadError(null); handleUploadStats(); }}
                    disabled={isUploading}
                    className="text-white flex-shrink-0"
                    style={{ backgroundColor: '#ef4444' }}
                    size="sm"
                  >
                    <RefreshCw className="w-4 h-4 mr-1" />
                    Retry
                  </Button>
                </div>
              )}
              {isUploading && (
                <div className="w-full">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-medium text-gray-300">Processing with Claude AI...</span>
                    <span className="text-xs font-bold" style={{ color: theme.primary }}>{uploadProgress}%</span>
                  </div>
                  <div className="w-full bg-gray-800 rounded-full h-3 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300 ease-out"
                      style={{
                        width: `${uploadProgress}%`,
                        backgroundColor: theme.primary,
                        boxShadow: `0 0 8px ${theme.primary}88`,
                      }}
                    />
                  </div>
                </div>
              )}
              <Button
                onClick={handleUploadStats}
                disabled={isUploading || (!uploadText.trim() && uploadImages.length === 0) || !selectedSeason}
                className="text-white"
                style={{ backgroundColor: theme.primary }}
              >
                {isUploading ? (
                  <span className="flex items-center gap-2">
                    <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    Processing... {uploadProgress}%
                  </span>
                ) : (
                  'Process & Update Stats'
                )}
              </Button>
            </div>
          </div>
        </div>
        </>)}

        {/* Layout Reorder Panel */}
        <AnimatePresence>
          {isEditingLayout && selectedSeason && (
            <motion.div
              initial={{ opacity: 0, x: 300 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 300 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="fixed top-14 sm:top-20 right-2 sm:right-4 z-50 w-72 max-h-[80vh] bg-[#12121c] border border-gray-700 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Settings className="w-4 h-4 text-blue-400" />
                  <span className="text-sm font-bold text-white">Edit Layout</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={resetSectionOrder}
                    className="p-1.5 text-gray-500 hover:text-amber-400 transition-colors"
                    title="Reset to default order"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setIsEditingLayout(false)}
                    className="p-1.5 text-gray-500 hover:text-white transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="overflow-y-auto max-h-[calc(80vh-56px)]">
                <div className="p-2 space-y-1">
                  {sectionOrder.map((sectionId, idx) => {
                    const label = SECTION_LABELS[sectionId];
                    if (!label) return null;
                    const navIcons: Record<string, React.ReactNode> = {
                      'section-totals': <BarChart3 className="w-3.5 h-3.5" />,
                      'section-last-match': <Swords className="w-3.5 h-3.5" />,
                      'section-matches': <Calendar className="w-3.5 h-3.5" />,
                      'section-advanced-stats': <Activity className="w-3.5 h-3.5" />,
                      'section-top-scorers': <Target className="w-3.5 h-3.5" />,
                      'section-contributions': <Activity className="w-3.5 h-3.5" />,
                      'section-position-charts': <Users className="w-3.5 h-3.5" />,
                      'section-streaks': <Flame className="w-3.5 h-3.5" />,
                      'section-ratings': <Star className="w-3.5 h-3.5" />,
                      'section-momentum-form': <TrendingUp className="w-3.5 h-3.5" />,
                      'section-home-away': <Home className="w-3.5 h-3.5" />,
                      'section-home-away-detail': <Plane className="w-3.5 h-3.5" />,
                      'section-goals-timing': <Timer className="w-3.5 h-3.5" />,
                      'section-partnerships': <GitBranch className="w-3.5 h-3.5" />,
                      'section-impact': <Zap className="w-3.5 h-3.5" />,
                      'section-perf-month': <Calendar className="w-3.5 h-3.5" />,
                      'section-milestones': <Award className="w-3.5 h-3.5" />,
                      'section-rival-manager': <UserCircle className="w-3.5 h-3.5" />,
                      'section-rival-teams': <Swords className="w-3.5 h-3.5" />,
                      'section-clutch-players': <Zap className="w-3.5 h-3.5" />,
                      'section-timeline': <Timer className="w-3.5 h-3.5" />,
                      'section-projection': <TrendingUp className="w-3.5 h-3.5" />,
                      'section-team-profile': <Activity className="w-3.5 h-3.5" />,
                      'section-dominance': <Crown className="w-3.5 h-3.5" />,
                      'section-half-season': <BarChart3 className="w-3.5 h-3.5" />,
                      'section-appearances': <Users className="w-3.5 h-3.5" />,
                      'section-upload': <Upload className="w-3.5 h-3.5" />,
                    };
                    return (
                      <div
                        key={sectionId}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', sectionId);
                          (e.currentTarget as HTMLElement).style.opacity = '0.5';
                        }}
                        onDragEnd={(e) => {
                          (e.currentTarget as HTMLElement).style.opacity = '1';
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          (e.currentTarget as HTMLElement).classList.add('ring-2', 'ring-blue-500');
                        }}
                        onDragLeave={(e) => {
                          (e.currentTarget as HTMLElement).classList.remove('ring-2', 'ring-blue-500');
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          (e.currentTarget as HTMLElement).classList.remove('ring-2', 'ring-blue-500');
                          const fromId = e.dataTransfer.getData('text/plain');
                          if (fromId && fromId !== sectionId) {
                            const newOrder = [...sectionOrder];
                            const fromIndex = newOrder.indexOf(fromId);
                            const toIndex = newOrder.indexOf(sectionId);
                            newOrder.splice(fromIndex, 1);
                            newOrder.splice(toIndex, 0, fromId);
                            saveSectionOrder(newOrder);
                          }
                        }}
                        onTouchStart={(e) => {
                          const el = e.currentTarget as HTMLElement;
                          el.dataset.touchStartY = String(e.touches[0].clientY);
                          el.style.zIndex = '10';
                        }}
                        onTouchMove={(e) => {
                          e.preventDefault();
                          const el = e.currentTarget as HTMLElement;
                          const startY = Number(el.dataset.touchStartY || 0);
                          const dy = e.touches[0].clientY - startY;
                          el.style.transform = `translateY(${dy}px)`;
                          el.style.opacity = '0.8';
                        }}
                        onTouchEnd={(e) => {
                          const el = e.currentTarget as HTMLElement;
                          el.style.transform = '';
                          el.style.opacity = '1';
                          el.style.zIndex = '';
                          // Find target element under touch point
                          const touch = e.changedTouches[0];
                          el.style.pointerEvents = 'none';
                          const target = document.elementFromPoint(touch.clientX, touch.clientY);
                          el.style.pointerEvents = '';
                          if (target) {
                            const targetItem = (target as HTMLElement).closest('[data-reorder-id]');
                            if (targetItem) {
                              const targetId = targetItem.getAttribute('data-reorder-id');
                              if (targetId && targetId !== sectionId) {
                                const newOrder = [...sectionOrder];
                                const fromIndex = newOrder.indexOf(sectionId);
                                const toIndex = newOrder.indexOf(targetId);
                                newOrder.splice(fromIndex, 1);
                                newOrder.splice(toIndex, 0, sectionId);
                                saveSectionOrder(newOrder);
                              }
                            }
                          }
                        }}
                        data-reorder-id={sectionId}
                        className="flex items-center gap-2 px-3 py-2.5 bg-[#0f0f1a] border border-gray-800/50 rounded-xl cursor-grab active:cursor-grabbing hover:border-gray-600 transition-all select-none touch-none"
                      >
                        <GripVertical className="w-4 h-4 text-gray-600 flex-shrink-0" />
                        <span className="text-gray-500 flex-shrink-0">{navIcons[sectionId]}</span>
                        <span className="text-sm text-gray-300 flex-1 truncate">{label}</span>
                        <div className="flex items-center gap-0.5 flex-shrink-0">
                          <button
                            onClick={(e) => { e.stopPropagation(); moveSectionInOrder(sectionId, -1); }}
                            disabled={idx === 0}
                            className="p-1 text-gray-500 hover:text-white disabled:opacity-20 transition-colors"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); moveSectionInOrder(sectionId, 1); }}
                            disabled={idx === sectionOrder.length - 1}
                            className="p-1 text-gray-500 hover:text-white disabled:opacity-20 transition-colors"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="px-4 py-2.5 border-t border-gray-800 text-center">
                <p className="text-[10px] text-gray-600">Drag items or use arrows to reorder sections</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

          {/* Home Page Layout Editor */}
          {isEditingLayout && !selectedSeason && teamOverviewData && (
            <motion.div
              initial={{ opacity: 0, x: 300 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 300 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="fixed top-14 sm:top-20 right-2 sm:right-4 z-50 w-72 max-h-[80vh] bg-[#12121c] border border-gray-700 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Settings className="w-4 h-4 text-blue-400" />
                  <span className="text-sm font-bold text-white">Edit Home Layout</span>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => { setHomeSectionOrder(DEFAULT_HOME_ORDER); localStorage.removeItem('fm-home-section-order'); }} className="p-1.5 text-gray-500 hover:text-amber-400 transition-colors" title="Reset to default order"><RotateCcw className="w-3.5 h-3.5" /></button>
                  <button onClick={() => setIsEditingLayout(false)} className="p-1.5 text-gray-500 hover:text-white transition-colors"><X className="w-4 h-4" /></button>
                </div>
              </div>
              <div className="overflow-y-auto max-h-[calc(80vh-56px)]">
                <div className="p-2 space-y-1">
                  {homeSectionOrder.map((sectionId, idx) => {
                    const label = HOME_SECTION_LABELS[sectionId];
                    if (!label) return null;
                    const homeNavIcons: Record<string, React.ReactNode> = {
                      'home-record': <BarChart3 className="w-3.5 h-3.5" />,
                      'home-advanced': <Activity className="w-3.5 h-3.5" />,
                      'home-trophies': <Trophy className="w-3.5 h-3.5" />,
                      'home-streaks': <Flame className="w-3.5 h-3.5" />,
                      'home-competitions': <Shield className="w-3.5 h-3.5" />,
                      'home-top-players': <Target className="w-3.5 h-3.5" />,
                      'home-appearances': <Users className="w-3.5 h-3.5" />,
                      'home-seasons': <Calendar className="w-3.5 h-3.5" />,
                      'home-rivals': <Swords className="w-3.5 h-3.5" />,
                      'home-clutch': <Zap className="w-3.5 h-3.5" />,
                      'home-partnerships': <GitBranch className="w-3.5 h-3.5" />,
                    };
                    return (
                      <div
                        key={sectionId}
                        draggable
                        onDragStart={(e) => { e.dataTransfer.setData('text/plain', sectionId); (e.currentTarget as HTMLElement).style.opacity = '0.5'; }}
                        onDragEnd={(e) => { (e.currentTarget as HTMLElement).style.opacity = '1'; }}
                        onDragOver={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).classList.add('ring-2', 'ring-blue-500'); }}
                        onDragLeave={(e) => { (e.currentTarget as HTMLElement).classList.remove('ring-2', 'ring-blue-500'); }}
                        onDrop={(e) => {
                          e.preventDefault();
                          (e.currentTarget as HTMLElement).classList.remove('ring-2', 'ring-blue-500');
                          const fromId = e.dataTransfer.getData('text/plain');
                          if (fromId && fromId !== sectionId) {
                            const newOrder = [...homeSectionOrder];
                            const fromIndex = newOrder.indexOf(fromId);
                            const toIndex = newOrder.indexOf(sectionId);
                            newOrder.splice(fromIndex, 1);
                            newOrder.splice(toIndex, 0, fromId);
                            saveHomeSectionOrder(newOrder);
                          }
                        }}
                        data-reorder-id={sectionId}
                        className="flex items-center gap-2 px-3 py-2.5 bg-[#0f0f1a] border border-gray-800/50 rounded-xl cursor-grab active:cursor-grabbing hover:border-gray-600 transition-all select-none touch-none"
                      >
                        <GripVertical className="w-4 h-4 text-gray-600 flex-shrink-0" />
                        <span className="text-gray-500 flex-shrink-0">{homeNavIcons[sectionId]}</span>
                        <span className="text-sm text-gray-300 flex-1 truncate">{label}</span>
                        <div className="flex items-center gap-0.5 flex-shrink-0">
                          <button onClick={(e) => { e.stopPropagation(); const n = [...homeSectionOrder]; const i = n.indexOf(sectionId); if (i > 0) { [n[i-1], n[i]] = [n[i], n[i-1]]; saveHomeSectionOrder(n); } }} disabled={idx === 0} className="p-1 text-gray-500 hover:text-white disabled:opacity-20 transition-colors"><ChevronUp className="w-3.5 h-3.5" /></button>
                          <button onClick={(e) => { e.stopPropagation(); const n = [...homeSectionOrder]; const i = n.indexOf(sectionId); if (i < n.length - 1) { [n[i], n[i+1]] = [n[i+1], n[i]]; saveHomeSectionOrder(n); } }} disabled={idx === homeSectionOrder.length - 1} className="p-1 text-gray-500 hover:text-white disabled:opacity-20 transition-colors"><ChevronDown className="w-3.5 h-3.5" /></button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="px-4 py-2.5 border-t border-gray-800 text-center">
                <p className="text-[10px] text-gray-600">Drag items or use arrows to reorder sections</p>
              </div>
            </motion.div>
          )}

        {/* Side Navigation Menu (dropdown from header) */}
        {((selectedSeason && matches.length > 0) || (!selectedSeason && teamOverviewData)) && (
          <>
            {isSideNavOpen && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="fixed top-12 sm:top-16 left-1 sm:left-3 z-40 bg-[#12121c] border border-gray-700 rounded-2xl shadow-2xl shadow-black/60 w-56 max-h-[70vh] overflow-y-auto"
              >
                <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
                  <span className="text-sm font-bold text-white">Navigate</span>
                  <button onClick={() => setIsSideNavOpen(false)} className="text-gray-500 hover:text-white transition-colors">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <nav className="py-2">
                  {(selectedSeason ? [
                    { id: 'section-totals', label: 'Season Totals', icon: <BarChart3 className="w-3.5 h-3.5" /> },
                    { id: 'section-last-match', label: 'Last Match', icon: <Swords className="w-3.5 h-3.5" /> },
                    { id: 'section-matches', label: 'Matches', icon: <Calendar className="w-3.5 h-3.5" /> },
                    { id: 'section-advanced-stats', label: 'Advanced Stats', icon: <Activity className="w-3.5 h-3.5" /> },
                    { id: 'section-top-scorers', label: 'Top Scorers & Assisters', icon: <Target className="w-3.5 h-3.5" /> },
                    { id: 'section-contributions', label: 'Goal Contributions', icon: <Activity className="w-3.5 h-3.5" /> },
                    { id: 'section-position-charts', label: 'Goals by Position', icon: <Users className="w-3.5 h-3.5" /> },
                    { id: 'section-streaks', label: 'Active Streaks', icon: <Flame className="w-3.5 h-3.5" /> },
                    { id: 'section-ratings', label: 'Player Ratings', icon: <Star className="w-3.5 h-3.5" /> },
                    { id: 'section-momentum-form', label: 'Momentum / Form', icon: <TrendingUp className="w-3.5 h-3.5" /> },
                    { id: 'section-home-away', label: 'Home vs Away', icon: <Home className="w-3.5 h-3.5" /> },
                    { id: 'section-home-away-detail', label: 'Home / Away Details', icon: <Plane className="w-3.5 h-3.5" /> },
                    { id: 'section-goals-timing', label: 'Goals by Time', icon: <Timer className="w-3.5 h-3.5" /> },
                    { id: 'section-partnerships', label: 'Goal Partnerships', icon: <GitBranch className="w-3.5 h-3.5" /> },
                    { id: 'section-impact', label: 'Impact Score', icon: <Zap className="w-3.5 h-3.5" /> },
                    { id: 'section-perf-month', label: 'Performance by Month', icon: <Calendar className="w-3.5 h-3.5" /> },
                    { id: 'section-milestones', label: 'Season Milestones', icon: <Award className="w-3.5 h-3.5" /> },
                    { id: 'section-rival-manager', label: 'Rival Manager', icon: <UserCircle className="w-3.5 h-3.5" /> },
                    { id: 'section-rival-teams', label: 'Rival Teams', icon: <Swords className="w-3.5 h-3.5" /> },
                    { id: 'section-clutch-players', label: 'Clutch Players', icon: <Zap className="w-3.5 h-3.5" /> },
                    { id: 'section-timeline', label: 'Season Timeline', icon: <Timer className="w-3.5 h-3.5" /> },
                    { id: 'section-projection', label: 'League Projection', icon: <TrendingUp className="w-3.5 h-3.5" /> },
                    { id: 'section-team-profile', label: 'Team Profile', icon: <Activity className="w-3.5 h-3.5" /> },
                    { id: 'section-dominance', label: 'Dominance Index', icon: <Crown className="w-3.5 h-3.5" /> },
                    { id: 'section-half-season', label: 'Half-Season Comparison', icon: <BarChart3 className="w-3.5 h-3.5" /> },
                    { id: 'section-appearances', label: 'Appearances', icon: <Users className="w-3.5 h-3.5" /> },
                    { id: 'section-upload', label: 'Upload Stats', icon: <Upload className="w-3.5 h-3.5" /> },
                  ] : [
                    { id: 'home-record', label: 'Overall Record', icon: <BarChart3 className="w-3.5 h-3.5" /> },
                    { id: 'home-advanced', label: 'Advanced Stats', icon: <Activity className="w-3.5 h-3.5" /> },
                    { id: 'home-trophies', label: 'Trophies', icon: <Trophy className="w-3.5 h-3.5" /> },
                    { id: 'home-streaks', label: 'All-Time Streaks', icon: <Flame className="w-3.5 h-3.5" /> },
                    { id: 'home-competitions', label: 'By Competition', icon: <Shield className="w-3.5 h-3.5" /> },
                    { id: 'home-top-players', label: 'Top Players', icon: <Target className="w-3.5 h-3.5" /> },
                    { id: 'home-seasons', label: 'Season by Season', icon: <Calendar className="w-3.5 h-3.5" /> },
                    { id: 'home-rivals', label: 'Rival Teams', icon: <Swords className="w-3.5 h-3.5" /> },
                    { id: 'home-clutch', label: 'Clutch Players', icon: <Zap className="w-3.5 h-3.5" /> },
                    { id: 'home-appearances', label: 'Appearances', icon: <Users className="w-3.5 h-3.5" /> },
                    { id: 'home-partnerships', label: 'Goal Partnerships', icon: <GitBranch className="w-3.5 h-3.5" /> },
                  ]).map(item => (
                    <button
                      key={item.id}
                      onClick={() => {
                        const el = document.getElementById(item.id);
                        if (el) {
                          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          setIsSideNavOpen(false);
                        }
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-gray-400 hover:text-white hover:bg-gray-800/50 transition-colors text-left"
                    >
                      <span className="text-gray-600">{item.icon}</span>
                      {item.label}
                    </button>
                  ))}
                </nav>
              </motion.div>
            )}
          </>
        )}

        {/* All Player Ratings Modal */}
        <AnimatePresence>
          {showAllRatings && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
              onClick={() => setShowAllRatings(false)}
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-[#12121c] rounded-2xl border border-gray-800 w-full max-w-lg max-h-[80vh] overflow-hidden shadow-2xl"
                onClick={e => e.stopPropagation()}
              >
                <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Star className="w-5 h-5 text-amber-400" />
                    <h3 className="text-lg font-bold text-white">All Rated Players</h3>
                  </span>
                  <button onClick={() => setShowAllRatings(false)} className="text-gray-400 hover:text-white transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="overflow-y-auto max-h-[calc(80vh-60px)] divide-y divide-gray-800/80">
                  {(() => {
                    const allRated = [...playerStats]
                      .filter(p => p.avg_rating && p.avg_rating > 0 && p.matches_played >= 20)
                      .sort((a, b) => (b.avg_rating || 0) - (a.avg_rating || 0));
                    return allRated.map((player, index) => {
                      const rating = player.avg_rating || 0;
                      const ratingColor = getRatingColor(rating);
                      const ratingBg = getRatingBg(rating);
                      return (
                        <div key={player.id} className="flex items-center justify-between px-4 py-3 hover:bg-gray-800/40 transition-colors">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-gray-600 font-mono text-sm w-5 text-center flex-shrink-0">{index + 1}</span>
                            <button
                              className="text-sm font-medium text-gray-200 hover:underline transition-colors text-left truncate"
                              onMouseEnter={e => (e.currentTarget.style.color = theme.primary)}
                              onMouseLeave={e => (e.currentTarget.style.color = '')}
                              onClick={() => { handlePlayerClick(player); setShowAllRatings(false); }}
                            >
                              {player.name}
                            </button>
                          </div>
                          <div className="flex items-center gap-3 flex-shrink-0">
                            <span className="text-xs text-gray-600">{player.matches_played} apps</span>
                            <span className={`font-bold text-base px-2.5 py-0.5 rounded-lg border ${ratingColor} ${ratingBg}`}>
                              {rating.toFixed(2)}
                            </span>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* All Player Appearances Modal */}
        <AnimatePresence>
          {showAllAppearances && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
              onClick={() => setShowAllAppearances(false)}
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-[#12121c] rounded-2xl border border-gray-800 w-full max-w-lg max-h-[80vh] overflow-hidden shadow-2xl"
                onClick={e => e.stopPropagation()}
              >
                <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Users className="w-5 h-5" style={{ color: theme.primary }} />
                    <h3 className="text-lg font-bold text-white">All Player Appearances</h3>
                  </span>
                  <button onClick={() => setShowAllAppearances(false)} className="text-gray-400 hover:text-white transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="overflow-y-auto max-h-[calc(80vh-60px)] divide-y divide-gray-800/80">
                  {(() => {
                    const allByApps = [...playerStats].sort((a, b) => b.matches_played - a.matches_played);
                    return allByApps.map((player, index) => (
                      <div key={player.id} className="flex items-center justify-between px-4 py-3 hover:bg-gray-800/40 transition-colors">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-gray-600 font-mono text-sm w-5 text-center flex-shrink-0">{index + 1}</span>
                          <button
                            className="text-sm font-medium text-gray-200 hover:underline transition-colors text-left truncate"
                            onMouseEnter={e => (e.currentTarget.style.color = theme.primary)}
                            onMouseLeave={e => (e.currentTarget.style.color = '')}
                            onClick={() => { handlePlayerClick(player); setShowAllAppearances(false); }}
                          >
                            {player.name}
                          </button>
                        </div>
                        <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
                          {player.goals > 0 && (
                            <span className="text-xs font-semibold text-emerald-400 bg-emerald-500/15 px-2 py-0.5 rounded-full border border-emerald-500/20">
                              {player.goals}G
                            </span>
                          )}
                          {player.assists > 0 && (
                            <span className="text-xs font-semibold text-blue-400 bg-blue-500/15 px-2 py-0.5 rounded-full border border-blue-500/20">
                              {player.assists}A
                            </span>
                          )}
                          <div className="text-right w-14">
                            <span className="font-bold text-base text-white">{player.matches_played}</span>
                            <span className="text-xs text-gray-500 ml-1">apps</span>
                          </div>
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Stat Drill-Down Modal */}
        <AnimatePresence>
          {streakDetail && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
              onClick={() => setStreakDetail(null)}
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-[#12121c] rounded-2xl border border-gray-800 shadow-2xl max-w-lg w-full max-h-[80vh] overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-bold text-white flex items-center gap-2">
                      <Flame className="w-5 h-5 text-orange-400" />
                      {streakDetail.title}
                    </h3>
                    {streakDetail.playerName && (
                      <p className="text-sm text-gray-400 mt-0.5 cursor-pointer hover:text-emerald-400 transition-colors" onClick={() => { navigateToPlayer(streakDetail.playerName!); setStreakDetail(null); }}>{streakDetail.playerName}</p>
                    )}
                  </div>
                  <button onClick={() => setStreakDetail(null)} className="text-gray-500 hover:text-white transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="overflow-y-auto max-h-[60vh] divide-y divide-gray-800/50">
                  {streakDetail.matches.map((m, i) => (
                    <div key={i} className="px-5 py-3 flex items-center justify-between hover:bg-gray-800/30 transition-colors cursor-pointer" onClick={() => { if (m.id) { setStreakDetail(null); setViewingMatchId(m.id); } }}>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-white truncate">vs {m.opponent}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          {m.match_date && <span className="text-xs text-gray-500">{m.match_date}</span>}
                          <span className={cn("text-xs", getCompetitionTheme(m.competition).color)}>{m.competition}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 flex-shrink-0">
                        {streakDetail.statKey === 'goals' && m.goals != null && (
                          <span className="text-xs font-semibold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded">{m.goals} {m.goals === 1 ? 'goal' : 'goals'}</span>
                        )}
                        {streakDetail.statKey === 'assists' && m.assists != null && (
                          <span className="text-xs font-semibold text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded">{m.assists} {m.assists === 1 ? 'assist' : 'assists'}</span>
                        )}
                        <span className={`text-sm font-bold ${m.goals_for > m.goals_against ? 'text-emerald-400' : m.goals_for < m.goals_against ? 'text-rose-400' : 'text-gray-400'}`}>
                          {m.goals_for}-{m.goals_against}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="px-5 py-3 border-t border-gray-800 text-center">
                  <span className="text-sm text-gray-400">{streakDetail.matches.length} {streakDetail.matches.length === 1 ? 'match' : 'matches'}</span>
                </div>
              </motion.div>
            </motion.div>
          )}

          {/* Stat Detail Modal: best value + per-season averages */}
          {statDetailModal && teamOverviewData && (() => {
            const isBasic = statDetailModal.statKey.startsWith('__basic_');
            // Counter-type stats (totals, not averages) — keep full season data even with fewer matches
            const isCounter = ['penaltiesScored', 'ownGoals', '__basic_matches', '__basic_wins', '__basic_draws', '__basic_losses', '__basic_goalsFor', '__basic_goalsAgainst', '__basic_cleanSheets'].includes(statDetailModal.statKey);
            const basicFieldMap: Record<string, string> = {
              '__basic_matches': 'matches',
              '__basic_wins': 'wins',
              '__basic_draws': 'draws',
              '__basic_losses': 'losses',
              '__basic_goalsFor': 'goalsFor',
              '__basic_goalsAgainst': 'goalsAgainst',
              '__basic_cleanSheets': 'cleanSheets',
              '__basic_winRate': 'winRate',
            };
            const qualifyingSeasons = (teamOverviewData.seasons || [])
              .filter((s: any) => {
                if (s.matches < 1) return false;
                if (isBasic) {
                  const field = basicFieldMap[statDetailModal.statKey];
                  return s[field] != null;
                }
                return s.advancedStats && s.advancedStats[statDetailModal.statKey] != null;
              })
              .map((s: any) => {
                if (isBasic) {
                  const field = basicFieldMap[statDetailModal.statKey];
                  const base: any = { name: s.name, matches: s.matches, value: s[field] };
                  if (statDetailModal.statKey === '__basic_goalsFor') base.extra = `${(s.goalsFor / s.matches).toFixed(2)}/match`;
                  if (statDetailModal.statKey === '__basic_goalsAgainst') base.extra = `${(s.goalsAgainst / s.matches).toFixed(2)}/match`;
                  return base;
                }
                const base: any = { name: s.name, matches: s.matches, value: s.advancedStats[statDetailModal.statKey] };
                if (statDetailModal.statKey === 'penaltiesScored') {
                  base.extra = `${s.advancedStats.penaltiesScored}/${s.advancedStats.penaltiesWon} scored/won`;
                }
                return base;
              });
            const formatValue = (v: number) => {
              if (statDetailModal.statKey === '__basic_winRate') return `${v.toFixed(1)}%`;
              if (isCounter) return String(Math.round(v));
              if (statDetailModal.unit === '%') return `${v.toFixed(1)}%`;
              if (['xg', 'oppda'].includes(statDetailModal.statKey)) return v.toFixed(2);
              return v.toFixed(1);
            };
            // Find best value across qualifying seasons
            const best = qualifyingSeasons.length > 0
              ? qualifyingSeasons.reduce((b: any, s: any) =>
                  statDetailModal.higherIsBetter
                    ? (s.value > b.value ? s : b)
                    : (s.value < b.value ? s : b)
                , qualifyingSeasons[0])
              : null;
            // Sort seasons by season name ascending
            const sortedSeasons = [...qualifyingSeasons].sort((a: any, b: any) => (a.name || '').localeCompare(b.name || ''));
            return (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"
                onClick={() => setStatDetailModal(null)}
              >
                <motion.div
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.9, opacity: 0 }}
                  className="bg-[#12121c] rounded-2xl border border-gray-800 shadow-2xl max-w-md w-full max-h-[80vh] overflow-hidden"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
                    <h3 className="text-lg font-bold text-white flex items-center gap-2">
                      <Activity className="w-5 h-5" style={{ color: theme.primary }} />
                      {statDetailModal.label}
                    </h3>
                    <button onClick={() => setStatDetailModal(null)} className="text-gray-500 hover:text-white transition-colors">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="overflow-y-auto max-h-[60vh]">
                    {best ? (
                      <>
                        {/* Best value */}
                        <div className="px-5 py-4 bg-amber-500/5 border-b border-amber-500/20">
                          <div className="text-[10px] text-amber-400 uppercase tracking-wider font-semibold mb-1 flex items-center gap-1">
                            <Trophy className="w-3 h-3" /> {isCounter ? (statDetailModal.higherIsBetter ? 'Most in a Season' : 'Fewest in a Season (Best)') : 'All-Time Best'}
                          </div>
                          <div className="flex items-baseline gap-3">
                            <span className="text-2xl font-extrabold text-amber-400">{formatValue(best.value)}</span>
                            <span className="text-sm text-gray-400">{best.name}</span>
                            <span className="text-[10px] text-gray-500 ml-auto">{best.matches} matches</span>
                          </div>
                          {best.extra && <div className="text-[10px] text-amber-400/70 mt-1">{best.extra}</div>}
                        </div>
                        {/* Per-season values */}
                        <div className="px-5 py-3">
                          <div className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mb-2">
                            {isCounter ? 'Per-Season Totals' : 'Per-Season Averages'}
                          </div>
                          <div className="space-y-1.5">
                            {sortedSeasons.map((s: any) => (
                              <div key={s.name} className={cn("flex items-center justify-between px-3 py-2 rounded-lg", s.name === best.name ? "bg-amber-500/10 border border-amber-500/30" : "bg-[#0a0a15] border border-gray-800/50")}>
                                <div>
                                  <div className="text-sm font-medium text-white">{s.name}</div>
                                  <div className="text-[10px] text-gray-500">{s.matches} matches{s.extra ? ` · ${s.extra}` : ''}</div>
                                </div>
                                <div className={cn("text-base font-bold", s.name === best.name ? "text-amber-400" : "text-white")}>{formatValue(s.value)}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="px-5 py-8 text-center text-gray-500 text-sm">
                        No seasons have data for this stat yet.
                      </div>
                    )}
                  </div>
                </motion.div>
              </motion.div>
            );
          })()}

          {statDrillDown && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4"
              onClick={() => setStatDrillDown(null)}
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-[#12121c] rounded-2xl border border-gray-800 w-full max-w-lg max-h-[85vh] overflow-hidden shadow-2xl"
                onClick={e => e.stopPropagation()}
              >
                <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Activity className="w-5 h-5" style={{ color: theme.primary }} />
                    <h3 className="text-lg font-bold text-white">{statDrillDown.title} — Per Match</h3>
                  </span>
                  <button onClick={() => setStatDrillDown(null)} className="text-gray-400 hover:text-white transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="overflow-y-auto max-h-[calc(80vh-60px)]">
                  {(() => {
                    const key = statDrillDown.key;
                    const valueLabel = key === 'result' ? 'Result'
                      : key === 'goals_for' ? 'Goals'
                      : key === 'goals_against' ? 'Conceded'
                      : key === 'assists' ? 'Assists'
                      : key === 'possession' ? 'Possession'
                      : key === 'shot_conversion' ? 'Conv %'
                      : key === 'shots_on_target' ? 'SOT'
                      : key === 'xg' ? 'xG'
                      : key === 'oppda' ? 'OPPDA'
                      : key === 'penalties' ? 'Pen'
                      : key === 'corners' ? 'Corners'
                      : key === 'fouls' ? 'Fouls'
                      : key === 'crossing' ? 'Crosses'
                      : key === 'clear_cut_chances' ? 'CCC'
                      : key === 'pass_accuracy' ? 'Pass %'
                      : key === 'woodwork' ? 'Woodwork'
                      : key === 'final_third_passes' ? 'Final 3rd'
                      : key === 'offsides' ? 'Offsides'
                      : key === 'own_goals' ? 'Own Goals'
                      : key === 'yellow_cards' ? 'Yellows'
                      : key === 'red_cards' ? 'Reds'
                      : 'Value';
                    return (
                    <table className="w-full text-sm table-fixed">
                      <thead className="sticky top-0 bg-[#12121c]">
                        <tr className="border-b border-gray-800">
                          <th className="text-left px-3 py-2 text-gray-400 font-medium w-[35%]">Opponent</th>
                          <th className="text-left px-2 py-2 text-gray-400 font-medium w-[40%]">Competition</th>
                          <th className="text-right px-3 py-2 text-gray-400 font-medium w-[25%]">{valueLabel}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-800/60">
                        {matches.filter(m => {
                          if (statDrillDown.venue === 'home' && m.venue && m.venue !== 'home') return false;
                          if (statDrillDown.venue === 'home' && !m.venue) return true; // default
                          if (statDrillDown.venue === 'away' && m.venue !== 'away') return false;
                          if (statDrillDown.resultFilter) {
                            const r = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                            if (r !== statDrillDown.resultFilter) return false;
                          }
                          return true;
                        }).map((m) => {
                        let displayValue: string = '-';
                        if (key === 'result') {
                          const r = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                          displayValue = `${r} ${m.goals_for}-${m.goals_against}`;
                        } else if (key === 'goals_for') {
                          displayValue = String(m.goals_for);
                        } else if (key === 'goals_against') {
                          displayValue = String(m.goals_against);
                        } else if (key === 'assists') {
                          const assists = (m.player_stats || []).reduce((s: number, p: any) => s + (Number(p.assists) || 0), 0);
                          displayValue = String(assists);
                        } else if (key === 'possession') {
                          displayValue = `${m.possession}%`;
                        } else if (key === 'shot_conversion') {
                          displayValue = m.total_shots > 0 ? `${((m.goals_for / m.total_shots) * 100).toFixed(1)}%` : '-';
                        } else if (key === 'shots_on_target') {
                          displayValue = `${m.shots_on_target || 0}/${m.total_shots || 0}`;
                        } else if (key === 'xg') {
                          displayValue = String(m.xg || 0);
                        } else if (key === 'oppda') {
                          displayValue = String(m.oppda || 0);
                        } else if (key === 'penalties') {
                          displayValue = `${m.penalties_scored || 0}/${m.penalties_won || 0}`;
                        } else if (key === 'corners') {
                          displayValue = String(m.corners || 0);
                        } else if (key === 'fouls') {
                          displayValue = String(m.fouls || 0);
                        } else if (key === 'crossing') {
                          displayValue = m.crosses_total > 0 ? `${((m.crosses_completed / m.crosses_total) * 100).toFixed(1)}% (${m.crosses_completed}/${m.crosses_total})` : '-';
                        } else if (key === 'clear_cut_chances') {
                          displayValue = String(m.clear_cut_chances || 0);
                        } else if (key === 'pass_accuracy') {
                          displayValue = m.pass_accuracy ? `${m.pass_accuracy}%` : '-';
                        } else if (key === 'woodwork') {
                          displayValue = String(m.woodwork || 0);
                        } else if (key === 'final_third_passes') {
                          displayValue = String(m.final_third_passes || 0);
                        } else if (key === 'offsides') {
                          displayValue = String(m.offsides || 0);
                        } else if (key === 'own_goals') {
                          displayValue = String(m.own_goals || 0);
                        } else if (key === 'yellow_cards') {
                          const yc = (m.player_stats || []).reduce((s, p) => s + (p.yellow_cards || 0), 0);
                          displayValue = String(yc);
                        } else if (key === 'red_cards') {
                          const rc = (m.player_stats || []).reduce((s, p) => s + (p.red_cards || 0), 0);
                          displayValue = String(rc);
                        }

                        // Get player names for card/assist drilldowns
                        const cardRecipients = (key === 'yellow_cards' || key === 'red_cards')
                          ? (m.player_stats || []).filter(p => key === 'yellow_cards' ? (p.yellow_cards || 0) > 0 : (p.red_cards || 0) > 0).map(p => p.name)
                          : key === 'assists'
                          ? (m.player_stats || []).filter(p => (Number(p.assists) || 0) > 0).map(p => `${getLastName(p.name)} (${p.assists})`)
                          : [];

                        const resultColor = m.goals_for > m.goals_against ? 'text-emerald-400' : m.goals_for < m.goals_against ? 'text-rose-400' : 'text-gray-400';
                        return (
                          <tr key={m.id} className="hover:bg-gray-800/40 transition-colors cursor-pointer" onClick={() => { setStatDrillDown(null); setViewingMatchId(m.id); }}>
                            <td className="px-3 py-2.5">
                              <span className="text-white text-xs sm:text-sm">{m.opponent}</span>
                              <span className={`ml-1.5 text-[10px] sm:text-xs font-semibold ${resultColor}`}>
                                {m.goals_for}-{m.goals_against}
                              </span>
                            </td>
                            <td className="px-2 py-2.5 text-[10px] sm:text-xs">
                              <span className={getCompetitionTheme(m.competition).color}>{m.competition}</span>
                              {cardRecipients.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-0.5">
                                  {cardRecipients.map((name, i) => (
                                    <span key={i} className={cn("text-[10px] px-1 py-0.5 rounded", key === 'yellow_cards' ? 'bg-yellow-400/10 text-yellow-400' : key === 'assists' ? 'bg-blue-400/10 text-blue-400' : 'bg-rose-400/10 text-rose-400')}>
                                      {key === 'assists' ? name : getLastName(name)}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold text-white text-xs sm:text-sm">{displayValue}</td>
                          </tr>
                        );
                      })}
                      </tbody>
                    </table>
                    );
                  })()}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Match Detail Modal */}
        <AnimatePresence>
          {viewingMatchId && (() => {
            const vm = matches.find(m => m.id === viewingMatchId);
            if (!vm) return null;
            const result = vm.goals_for > vm.goals_against ? 'W' : vm.goals_for < vm.goals_against ? 'L' : 'D';
            const resultLabel = result === 'W' ? 'Win' : result === 'L' ? 'Loss' : 'Draw';
            const resultColor = result === 'W' ? 'text-emerald-400' : result === 'L' ? 'text-rose-400' : 'text-gray-400';
            const resultBg = result === 'W' ? 'bg-emerald-500/10 border-emerald-500/30' : result === 'L' ? 'bg-rose-500/10 border-rose-500/30' : 'bg-gray-700/30 border-gray-600/30';
            // Navigation: sort matches by date (desc) within current season only
            const sortedForNav = matches.slice().sort((a, b) => (b.match_date || '').localeCompare(a.match_date || ''));
            const currentIdx = sortedForNav.findIndex(m => m.id === viewingMatchId);
            const prevMatch = currentIdx > 0 ? sortedForNav[currentIdx - 1] : null;
            const nextMatch = currentIdx < sortedForNav.length - 1 ? sortedForNav[currentIdx + 1] : null;
            return (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4"
                onClick={() => setViewingMatchId(null)}
              >
                {/* Left navigation arrow */}
                {prevMatch && (
                  <button
                    onClick={(e) => { e.stopPropagation(); setViewingMatchId(prevMatch.id); }}
                    className="absolute left-2 sm:left-6 top-1/2 -translate-y-1/2 z-[51] bg-gray-800/80 hover:bg-gray-700 text-gray-300 hover:text-white rounded-full p-2 sm:p-3 transition-all shadow-lg border border-gray-700/50"
                    title={prevMatch.opponent}
                  >
                    <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
                  </button>
                )}
                {/* Right navigation arrow */}
                {nextMatch && (
                  <button
                    onClick={(e) => { e.stopPropagation(); setViewingMatchId(nextMatch.id); }}
                    className="absolute right-2 sm:right-6 top-1/2 -translate-y-1/2 z-[51] bg-gray-800/80 hover:bg-gray-700 text-gray-300 hover:text-white rounded-full p-2 sm:p-3 transition-all shadow-lg border border-gray-700/50"
                    title={nextMatch.opponent}
                  >
                    <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
                  </button>
                )}
                <motion.div
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.9, opacity: 0 }}
                  className="bg-[#12121c] rounded-2xl border border-gray-800 w-full max-w-lg max-h-[90vh] overflow-hidden shadow-2xl"
                  onClick={e => e.stopPropagation()}
                >
                  {/* Header */}
                  <div className="px-5 py-4 border-b border-gray-800">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <Trophy className="w-5 h-5" style={{ color: theme.primary }} />
                        <h3 className="text-lg font-bold text-white">Match Details</h3>
                      </div>
                      <div className="flex items-center gap-1">
                        <button onClick={() => { setViewingMatchId(null); setEditingMatch(vm); setIsAddingPlayer(false); }} className="text-gray-400 hover:text-white transition-colors p-1 rounded-lg hover:bg-gray-800" title="Edit match">
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button onClick={() => setViewingMatchId(null)} className="text-gray-400 hover:text-white transition-colors">
                          <X className="w-5 h-5" />
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-gray-400 cursor-pointer hover:text-white hover:underline transition-colors" onClick={() => { setViewingMatchId(null); fetchOpponentH2H(vm.opponent); }}>{vm.opponent}</p>
                        <p className={cn("text-xs", getCompetitionTheme(vm.competition).color)}>{vm.competition}</p>
                      </div>
                      <div className="text-right">
                        <p className={`text-2xl font-bold ${resultColor}`}>{vm.goals_for}–{vm.goals_against}</p>
                        <span className={`text-xs font-bold px-2 py-0.5 rounded border ${resultBg} ${resultColor}`}>{resultLabel}</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between mt-2">
                      <div className="flex items-center gap-3 text-xs text-gray-500">
                        {vm.match_date && <span>{new Date(vm.match_date + 'T00:00:00').toLocaleDateString('en-GB')}</span>}
                        {vm.venue && <span className="capitalize">{vm.venue === 'home' ? 'Home' : vm.venue === 'away' ? 'Away' : 'Neutral'}</span>}
                      </div>
                      <span className="text-[10px] text-gray-600">{currentIdx + 1} / {sortedForNav.length}</span>
                    </div>
                  </div>

                  <div className="overflow-y-auto max-h-[calc(90vh-140px)] p-4 space-y-4">
                    {/* Opponent Info */}
                    {(vm.opponent_manager || vm.opponent_formation) && (
                      <div className="flex items-center gap-2 flex-wrap">
                        {vm.opponent_manager && (() => {
                          const record = managerRecordMap[vm.opponent_manager];
                          return (
                            <button
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-gray-800/50 border border-gray-700/30 text-xs text-gray-300 hover:bg-gray-700/50 hover:text-white transition-colors"
                              onClick={(e) => { e.stopPropagation(); setViewingMatchId(null); setSelectedManager(vm.opponent_manager); }}
                            >
                              <UserCircle className="w-3 h-3" /> {vm.opponent_manager}
                              {record && record.allTime && (
                                <span className="text-[10px] text-gray-500 ml-0.5">
                                  (<span className="text-emerald-400">{record.allTime.wins}W</span>{' '}
                                  <span className="text-gray-400">{record.allTime.draws}D</span>{' '}
                                  <span className="text-red-400">{record.allTime.losses}L</span>)
                                </span>
                              )}
                            </button>
                          );
                        })()}
                        {vm.opponent_formation && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-purple-500/10 border border-purple-500/30 text-xs text-purple-300">
                            {vm.opponent_formation}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Goal Events */}
                    {vm.goal_events && vm.goal_events.filter((ge: any) => !ge.is_penalty_missed).length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-gray-400 uppercase mb-2">Goal Events</p>
                        <div className="space-y-1.5">
                          {[...vm.goal_events]
                            .filter((ge: any) => !ge.is_penalty_missed)
                            .sort((a: any, b: any) => (a.minute || 0) - (b.minute || 0))
                            .map((ge: any, i: number) => (
                              <div key={i} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-gray-800/30">
                                {ge.minute ? (
                                  <span className="text-xs text-gray-500 font-mono w-8 shrink-0">{ge.minute}'</span>
                                ) : (
                                  <span className="text-xs text-gray-600 font-mono w-8 shrink-0">—</span>
                                )}
                                <div className="flex-1 min-w-0">
                                  {ge.is_own_goal ? (
                                    <span className="text-sm text-rose-400">{ge.player_name || 'Unknown'} <span className="text-[10px] text-rose-500">(o.g.)</span></span>
                                  ) : (
                                    <span className="text-sm text-emerald-400 font-medium">{ge.player_name || 'Unknown'}</span>
                                  )}
                                  {ge.is_penalty && !ge.is_own_goal && (
                                    <span className="text-[10px] text-amber-400 ml-1">(Pen)</span>
                                  )}
                                  {ge.assist_player_name && (
                                    <span className="text-xs text-blue-400 ml-1.5">({ge.assist_player_name})</span>
                                  )}
                                </div>
                                <Target className="w-3 h-3 text-gray-600 shrink-0" />
                              </div>
                            ))}
                        </div>
                      </div>
                    )}

                    {/* Core Stats */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">Possession</p>
                        <p className="font-semibold text-white text-sm">{vm.possession}%</p>
                      </div>
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">xG</p>
                        <p className="font-semibold text-white text-sm">{vm.xg}</p>
                      </div>
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">OPPDA</p>
                        <p className="font-semibold text-white text-sm">{vm.oppda}</p>
                      </div>
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">Shot Conv.</p>
                        <p className="font-semibold text-white text-sm">{vm.total_shots > 0 ? ((vm.goals_for / vm.total_shots) * 100).toFixed(1) : '0'}%</p>
                      </div>
                      {vm.possession > 0 && (() => {
                        const dom = calcMatchDominance(vm);
                        return (
                          <div className="text-center bg-gray-800/30 rounded-lg p-2 col-span-2 sm:col-span-1">
                            <p className="text-[10px] text-gray-500">Dominance</p>
                            <p className={cn("font-semibold text-sm", dom.score >= 70 ? 'text-emerald-400' : dom.score >= 50 ? 'text-amber-400' : 'text-rose-400')}>{dom.score.toFixed(1)}</p>
                            <div className="mt-1 space-y-0.5">
                              {dom.breakdown.map(f => (
                                <div key={f.label} className="flex justify-between text-[9px] text-gray-500">
                                  <span>{f.label}</span>
                                  <span className={f.contribution >= 70 ? 'text-emerald-400' : f.contribution >= 50 ? 'text-amber-400' : 'text-rose-400'}>{f.contribution}%</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Advanced Stats */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">Shots on Target</p>
                        <p className="font-semibold text-white text-sm">{vm.shots_on_target || 0}/{vm.total_shots || 0}</p>
                      </div>
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">Penalties</p>
                        <p className="font-semibold text-white text-sm">{vm.penalties_scored || 0}/{vm.penalties_won || 0}</p>
                      </div>
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">Corners</p>
                        <p className="font-semibold text-white text-sm">{vm.corners || 0}</p>
                      </div>
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">Fouls</p>
                        <p className="font-semibold text-white text-sm">{vm.fouls || 0}</p>
                      </div>
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">Crossing</p>
                        <p className="font-semibold text-white text-sm">{vm.crosses_total > 0 ? `${((vm.crosses_completed / vm.crosses_total) * 100).toFixed(1)}%` : '-'}</p>
                      </div>
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">Clear Cut Chances</p>
                        <p className="font-semibold text-white text-sm">{vm.clear_cut_chances || 0}</p>
                      </div>
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">Pass Accuracy</p>
                        <p className="font-semibold text-white text-sm">{vm.pass_accuracy ? `${vm.pass_accuracy}%` : '-'}</p>
                      </div>
                      <div className="text-center bg-gray-800/30 rounded-lg p-2">
                        <p className="text-[10px] text-gray-500">Woodwork</p>
                        <p className="font-semibold text-white text-sm">{vm.woodwork || 0}</p>
                      </div>
                      {(vm.final_third_passes || 0) > 0 && (
                        <div className="text-center bg-gray-800/30 rounded-lg p-2">
                          <p className="text-[10px] text-gray-500">Final Third Passes</p>
                          <p className="font-semibold text-white text-sm">{vm.final_third_passes}</p>
                        </div>
                      )}
                      {(vm.offsides || 0) > 0 && (
                        <div className="text-center bg-gray-800/30 rounded-lg p-2">
                          <p className="text-[10px] text-gray-500">Offsides</p>
                          <p className="font-semibold text-white text-sm">{vm.offsides}</p>
                        </div>
                      )}
                    </div>

                    {/* Player Stats */}
                    {vm.player_stats && vm.player_stats.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-gray-400 uppercase mb-2">Players</p>
                        <div className="space-y-1">
                          {[...vm.player_stats].sort((a, b) => (b.rating || 0) - (a.rating || 0)).map(ps => {
                            const penGoals = vm.goal_events?.filter(ge => ge.player_name === ps.name && ge.is_penalty).length || 0;
                            return (
                              <div key={ps.player_id} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-gray-800/30 hover:bg-gray-800/50 transition-colors cursor-pointer" onClick={() => { setViewingMatchId(null); navigateToPlayer(ps.name); }}>
                                <span className="text-sm text-gray-300">{ps.name}</span>
                                <div className="flex items-center gap-2">
                                  {ps.goals > 0 && <span className="text-xs text-emerald-400 font-bold">G{ps.goals}{penGoals > 0 ? <span className="text-amber-400 font-normal ml-0.5">({penGoals}P)</span> : ''}</span>}
                                  {ps.assists > 0 && <span className="text-xs text-blue-400 font-bold">A{ps.assists}</span>}
                                  {(ps.yellow_cards || 0) > 0 && <div className="w-2.5 h-3.5 rounded-sm bg-yellow-400" />}
                                  {(ps.red_cards || 0) > 0 && <div className="w-2.5 h-3.5 rounded-sm bg-rose-500" />}
                                  {ps.rating && ps.rating > 0 && <span className={cn("text-xs font-bold px-1.5 py-0.5 rounded", getRatingColor(ps.rating), getRatingBg(ps.rating))}>{ps.rating.toFixed(1)}</span>}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </motion.div>
              </motion.div>
            );
          })()}
        </AnimatePresence>

        {/* Opponent H2H Modal */}
        <AnimatePresence>
          {selectedOpponent && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-2 sm:p-4"
              onClick={() => { setSelectedOpponent(null); setOpponentH2HData(null); }}
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-[#12121c] rounded-2xl border border-gray-800 w-full max-w-lg max-h-[90vh] overflow-hidden shadow-2xl"
                onClick={e => e.stopPropagation()}
              >
                <div className="px-5 py-4 border-b border-gray-800">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Swords className="w-5 h-5" style={{ color: theme.primary }} />
                      <h3 className="text-lg font-bold text-white">vs {selectedOpponent}</h3>
                    </div>
                    <button onClick={() => { setSelectedOpponent(null); setOpponentH2HData(null); }} className="text-gray-400 hover:text-white transition-colors">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  {opponentH2HData && !loadingH2H && (
                    <p className="text-xs text-gray-500 mt-1">All-time record across {opponentH2HData.matches.length} matches</p>
                  )}
                </div>

                <div className="overflow-y-auto max-h-[calc(90vh-80px)] p-4 space-y-4">
                  {loadingH2H ? (
                    <div className="flex items-center justify-center py-8">
                      <RefreshCw className="w-6 h-6 text-gray-500 animate-spin" />
                    </div>
                  ) : opponentH2HData ? (
                    <>
                      {/* Record */}
                      <div className="grid grid-cols-3 gap-2">
                        <div className="bg-emerald-500/10 rounded-lg p-3 text-center border border-emerald-500/15">
                          <div className="text-[10px] text-emerald-500 uppercase tracking-wider">Wins</div>
                          <div className="text-2xl font-bold text-emerald-400">{opponentH2HData.record.wins}</div>
                        </div>
                        <div className="bg-gray-500/10 rounded-lg p-3 text-center border border-gray-600/15">
                          <div className="text-[10px] text-gray-400 uppercase tracking-wider">Draws</div>
                          <div className="text-2xl font-bold text-gray-300">{opponentH2HData.record.draws}</div>
                        </div>
                        <div className="bg-rose-500/10 rounded-lg p-3 text-center border border-rose-500/15">
                          <div className="text-[10px] text-rose-500 uppercase tracking-wider">Losses</div>
                          <div className="text-2xl font-bold text-rose-400">{opponentH2HData.record.losses}</div>
                        </div>
                      </div>

                      {/* Goals */}
                      <div className="grid grid-cols-2 gap-2">
                        <div className="bg-[#0f0f1a] rounded-lg p-3 text-center border border-gray-800/50">
                          <div className="text-[10px] text-gray-500 uppercase tracking-wider">Goals Scored</div>
                          <div className="text-xl font-bold text-white">{opponentH2HData.record.goalsFor}</div>
                          <div className="text-[10px] text-gray-600">{opponentH2HData.record.totalMatches > 0 ? (opponentH2HData.record.goalsFor / opponentH2HData.record.totalMatches).toFixed(2) : '0'}/match</div>
                        </div>
                        <div className="bg-[#0f0f1a] rounded-lg p-3 text-center border border-gray-800/50">
                          <div className="text-[10px] text-gray-500 uppercase tracking-wider">Goals Conceded</div>
                          <div className="text-xl font-bold text-white">{opponentH2HData.record.goalsAgainst}</div>
                          <div className="text-[10px] text-gray-600">{opponentH2HData.record.totalMatches > 0 ? (opponentH2HData.record.goalsAgainst / opponentH2HData.record.totalMatches).toFixed(2) : '0'}/match</div>
                        </div>
                      </div>

                      {/* Top scorers against this opponent */}
                      {(() => {
                        const scorerMap: Record<string, { name: string; goals: number; assists: number }> = {};
                        opponentH2HData.matches.forEach((m: any) => {
                          (m.player_stats || []).forEach((ps: any) => {
                            if (!scorerMap[ps.name]) scorerMap[ps.name] = { name: ps.name, goals: 0, assists: 0 };
                            scorerMap[ps.name].goals += ps.goals;
                            scorerMap[ps.name].assists += ps.assists;
                          });
                        });
                        const topScorers = Object.values(scorerMap).filter(p => p.goals > 0 || p.assists > 0).sort((a, b) => (b.goals + b.assists) - (a.goals + a.assists)).slice(0, 5);
                        if (topScorers.length === 0) return null;
                        return (
                          <div>
                            <p className="text-[10px] text-gray-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                              <Star className="w-3 h-3" /> Top Contributors
                            </p>
                            <div className="space-y-1">
                              {topScorers.map(p => (
                                <div key={p.name} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-gray-800/30">
                                  <span className="text-sm text-gray-300">{p.name}</span>
                                  <div className="flex items-center gap-2">
                                    {p.goals > 0 && <span className="text-xs text-emerald-400 font-bold">{p.goals}G</span>}
                                    {p.assists > 0 && <span className="text-xs text-blue-400 font-bold">{p.assists}A</span>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })()}

                      {/* Match List */}
                      <div>
                        <p className="text-[10px] text-gray-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                          <Calendar className="w-3 h-3" /> All Matches ({opponentH2HData.matches.length})
                        </p>
                        <div className="divide-y divide-gray-800/50 rounded-lg border border-gray-800/30 overflow-hidden max-h-72 overflow-y-auto">
                          {opponentH2HData.matches.map((m: any) => {
                            const r = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                            const rColor = r === 'W' ? 'text-emerald-400 bg-emerald-500/15' : r === 'L' ? 'text-rose-400 bg-rose-500/15' : 'text-gray-400 bg-gray-700/50';
                            return (
                              <div key={m.id} className="px-3 py-2 flex items-center gap-2 bg-[#0a0a15] hover:bg-[#0f0f1a] cursor-pointer transition-colors" onClick={() => { setSelectedOpponent(null); setOpponentH2HData(null); setViewingMatchId(m.id); }}>
                                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${rColor}`}>{r}</span>
                                <span className="text-xs text-gray-500 w-16 flex-shrink-0">
                                  {m.match_date ? new Date(m.match_date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' }) : '-'}
                                </span>
                                <span className="text-xs font-bold flex-shrink-0" style={{ color: theme.primary }}>{m.goals_for}-{m.goals_against}</span>
                                <span className={cn("text-[10px] flex-shrink-0", getCompetitionTheme(m.competition).color)}>{m.competition}</span>
                                <span className="text-[10px] text-gray-600 ml-auto flex-shrink-0">{m.season_name}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  ) : null}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>


        {/* ============================================================ */}
        {/* FEATURE: Power Rankings Modal */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showPowerRankings && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowPowerRankings(false)}>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-2xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="p-4 sm:p-6 border-b border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg" style={{ backgroundColor: theme.primary + '20' }}>
                      <TrendingUp className="w-5 h-5" style={{ color: theme.primary }} />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-white">Player Power Rankings</h2>
                      <p className="text-xs text-gray-500">Based on last 5 matches form vs season average</p>
                    </div>
                  </div>
                  <button onClick={() => setShowPowerRankings(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                </div>
                <div className="p-4 sm:p-6 space-y-3 max-h-[70vh] overflow-y-auto">
                  {loadingPowerRankings ? (
                    <div className="text-center py-12"><RefreshCw className="w-6 h-6 text-gray-500 animate-spin mx-auto" /><p className="text-sm text-gray-500 mt-2">Loading rankings...</p></div>
                  ) : powerRankingsData?.rankings?.length > 0 ? (
                    powerRankingsData.rankings.map((player: any, idx: number) => (
                      <div key={player.playerId} className="bg-[#12121c] border border-gray-800 rounded-xl p-4 hover:border-gray-700 transition-colors">
                        <div className="flex items-center gap-3">
                          <div className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm" style={{ backgroundColor: idx < 3 ? theme.primary + '30' : '#1a1a2e', color: idx < 3 ? theme.primary : '#6b7280' }}>
                            {idx + 1}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-white text-sm truncate">{player.name}</span>
                              {player.position && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded font-bold" style={{ backgroundColor: (POSITION_COLORS[player.position] || '#6b7280') + '20', color: POSITION_COLORS[player.position] || '#6b7280' }}>
                                  {POSITION_LABELS[player.position] || player.position}
                                </span>
                              )}
                              <span className={cn('text-[10px] font-bold px-1.5 py-0.5 rounded', player.trend === 'rising' ? 'bg-emerald-500/20 text-emerald-400' : player.trend === 'falling' ? 'bg-rose-500/20 text-rose-400' : 'bg-gray-700/50 text-gray-400')}>
                                {player.trend === 'rising' ? '▲ Rising' : player.trend === 'falling' ? '▼ Falling' : '● Stable'}
                              </span>
                            </div>
                            <div className="flex items-center gap-4 mt-1.5">
                              <span className="text-[10px] text-gray-500">
                                Recent: <span className="text-amber-400 font-bold">{player.recentAvgRating}</span>
                                <span className="text-gray-600 mx-1">|</span>
                                Season: <span className="text-gray-300">{player.seasonAvgRating}</span>
                                {player.ratingDiff !== 0 && (
                                  <span className={cn('ml-1 font-bold', player.ratingDiff > 0 ? 'text-emerald-400' : 'text-rose-400')}>
                                    ({player.ratingDiff > 0 ? '+' : ''}{player.ratingDiff})
                                  </span>
                                )}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 mt-1">
                              <span className="text-[10px] text-gray-500">Last 5: <span className="text-emerald-400 font-bold">{player.recentGoals}G</span> <span className="text-blue-400 font-bold">{player.recentAssists}A</span></span>
                              <span className="text-[10px] text-gray-600">Season: {player.totalGoals}G {player.totalAssists}A in {player.totalMatches} apps</span>
                            </div>
                            {/* Mini sparkline */}
                            <div className="flex items-end gap-[2px] mt-2 h-5">
                              {player.ratingHistory.slice(-10).map((h: any, i: number) => {
                                const height = h.rating > 0 ? Math.max(4, (h.rating / 10) * 20) : 2;
                                const color = h.rating >= 7.5 ? '#10b981' : h.rating >= 6.5 ? '#f59e0b' : h.rating > 0 ? '#ef4444' : '#1f2937';
                                return <div key={i} className="rounded-sm flex-shrink-0" style={{ width: 4, height, backgroundColor: color }} title={`Rating: ${h.rating}`} />;
                              })}
                            </div>
                          </div>
                          <div className="flex-shrink-0 text-right">
                            <div className="text-lg font-black" style={{ color: theme.primary }}>{player.powerScore}</div>
                            <div className="text-[10px] text-gray-500">Power</div>
                          </div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-gray-500 text-center py-8">Need at least 2 matches per player for rankings</p>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ============================================================ */}
        {/* FEATURE: Achievements Modal */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showAchievements && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowAchievements(false)}>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-2xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="p-4 sm:p-6 border-b border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-amber-500/20">
                      <Medal className="w-5 h-5 text-amber-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-white">Achievements</h2>
                      {achievementsData && <p className="text-xs text-gray-500">{achievementsData.unlocked}/{achievementsData.total} unlocked</p>}
                    </div>
                  </div>
                  <button onClick={() => setShowAchievements(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                </div>
                {achievementsData && (
                  <div className="p-4 sm:p-6 border-b border-gray-800">
                    <div className="w-full bg-gray-800 rounded-full h-3 overflow-hidden">
                      <motion.div initial={{ width: 0 }} animate={{ width: `${(achievementsData.unlocked / achievementsData.total) * 100}%` }} transition={{ duration: 1, delay: 0.3 }} className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-400" />
                    </div>
                    <p className="text-[10px] text-gray-500 mt-1 text-center">{Math.round((achievementsData.unlocked / achievementsData.total) * 100)}% Complete</p>
                  </div>
                )}
                <div className="p-4 sm:p-6 space-y-2 max-h-[60vh] overflow-y-auto">
                  {loadingAchievements ? (
                    <div className="text-center py-12"><RefreshCw className="w-6 h-6 text-gray-500 animate-spin mx-auto" /><p className="text-sm text-gray-500 mt-2">Loading achievements...</p></div>
                  ) : achievementsData?.achievements?.map((ach: any) => {
                    const iconMap: Record<string, React.ReactNode> = {
                      'trophy': <Trophy className="w-4 h-4" />, 'flame': <Flame className="w-4 h-4" />,
                      'shield': <Shield className="w-4 h-4" />, 'target': <Target className="w-4 h-4" />,
                      'trending-up': <TrendingUp className="w-4 h-4" />, 'zap': <Zap className="w-4 h-4" />,
                      'star': <Star className="w-4 h-4" />, 'award': <Award className="w-4 h-4" />,
                      'activity': <Activity className="w-4 h-4" />, 'home': <Home className="w-4 h-4" />,
                    };
                    const progress = ach.target ? Math.min(100, (ach.progress / ach.target) * 100) : 0;
                    return (
                      <div key={ach.id} className={cn('rounded-xl p-3 sm:p-4 border transition-colors', ach.unlocked ? 'bg-gradient-to-r from-amber-500/10 to-transparent border-amber-500/30' : 'bg-[#12121c] border-gray-800 opacity-60')}>
                        <div className="flex items-center gap-3">
                          <div className={cn('p-2 rounded-lg flex-shrink-0', ach.unlocked ? 'bg-amber-500/20 text-amber-400' : 'bg-gray-800 text-gray-600')}>
                            {iconMap[ach.icon] || <Trophy className="w-4 h-4" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className={cn('font-semibold text-sm', ach.unlocked ? 'text-white' : 'text-gray-500')}>{ach.title}</span>
                              {ach.unlocked && <Check className="w-4 h-4 text-amber-400 flex-shrink-0" />}
                            </div>
                            <p className="text-[10px] text-gray-500">{ach.description}</p>
                            {ach.target && !ach.unlocked && (
                              <div className="mt-1.5 flex items-center gap-2">
                                <div className="flex-1 bg-gray-800 rounded-full h-1.5 overflow-hidden">
                                  <div className="h-full rounded-full bg-gray-600" style={{ width: `${progress}%` }} />
                                </div>
                                <span className="text-[10px] text-gray-600 flex-shrink-0">{ach.progress}/{ach.target}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ============================================================ */}
        {/* FEATURE: Scout Report Modal */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showScoutReport && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowScoutReport(false)}>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-2xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="p-4 sm:p-6 border-b border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-blue-500/20">
                      <Search className="w-5 h-5 text-blue-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-white">Pre-Match Scout Report</h2>
                      <p className="text-xs text-gray-500">Intelligence on upcoming opponents</p>
                    </div>
                  </div>
                  <button onClick={() => setShowScoutReport(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                </div>
                <div className="p-4 sm:p-6">
                  {/* Opponent selector */}
                  <div className="mb-4">
                    <label className="text-xs text-gray-500 block mb-1">Select opponent to scout</label>
                    <div className="flex gap-2">
                      <select
                        value={scoutReportOpponent}
                        onChange={e => setScoutReportOpponent(e.target.value)}
                        className="flex-1 bg-[#12121c] border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-gray-500"
                      >
                        <option value="">Choose an opponent...</option>
                        {[...new Set(matches.map(m => m.opponent))].sort().map(opp => (
                          <option key={opp} value={opp}>{opp}</option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        className="text-xs"
                        style={{ backgroundColor: theme.primary }}
                        onClick={() => { if (scoutReportOpponent) fetchScoutReport(scoutReportOpponent); }}
                        disabled={!scoutReportOpponent || loadingScoutReport}
                      >
                        {loadingScoutReport ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : 'Scout'}
                      </Button>
                    </div>
                  </div>

                  {/* Scout report results */}
                  {scoutReportData && scoutReportData.hasHistory && (
                    <div className="space-y-4">
                      {/* H2H Record */}
                      <div className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
                        <h3 className="text-xs text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1.5"><Swords className="w-3.5 h-3.5" /> Head-to-Head Record</h3>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div><div className="text-2xl font-black text-emerald-400">{scoutReportData.record.wins}</div><div className="text-[10px] text-gray-500">Wins</div></div>
                          <div><div className="text-2xl font-black text-gray-400">{scoutReportData.record.draws}</div><div className="text-[10px] text-gray-500">Draws</div></div>
                          <div><div className="text-2xl font-black text-rose-400">{scoutReportData.record.losses}</div><div className="text-[10px] text-gray-500">Losses</div></div>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2 text-center">
                          <div className="bg-[#0f0f1a] rounded-lg p-2">
                            <div className="text-sm font-bold text-white">{scoutReportData.avgGoalsFor}</div>
                            <div className="text-[10px] text-gray-500">Avg Goals/Match</div>
                          </div>
                          <div className="bg-[#0f0f1a] rounded-lg p-2">
                            <div className="text-sm font-bold text-white">{scoutReportData.avgGoalsAgainst}</div>
                            <div className="text-[10px] text-gray-500">Avg Conceded/Match</div>
                          </div>
                        </div>
                        {scoutReportData.mostCommonResult && (
                          <div className="mt-2 text-center text-[10px] text-gray-500">Most common result: <span className="text-white font-bold">{scoutReportData.mostCommonResult.score}</span> ({scoutReportData.mostCommonResult.count}x)</div>
                        )}
                      </div>

                      {/* Opponent Info */}
                      {(scoutReportData.latestManager || scoutReportData.preferredFormation) && (
                        <div className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
                          <h3 className="text-xs text-gray-400 uppercase tracking-wider mb-2 flex items-center gap-1.5"><UserCircle className="w-3.5 h-3.5" /> Opponent Intel</h3>
                          {scoutReportData.latestManager && <p className="text-sm text-white">Manager: <span className="font-bold" style={{ color: theme.primary }}>{scoutReportData.latestManager}</span></p>}
                          {scoutReportData.preferredFormation && <p className="text-sm text-white mt-1">Preferred Formation: <span className="font-bold text-amber-400">{scoutReportData.preferredFormation}</span></p>}
                        </div>
                      )}

                      {/* Venue Breakdown */}
                      <div className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
                        <h3 className="text-xs text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1.5"><Home className="w-3.5 h-3.5" /> Venue Breakdown</h3>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="bg-[#0f0f1a] rounded-lg p-3 text-center">
                            <div className="text-[10px] text-gray-500 uppercase mb-1">Home</div>
                            <div className="text-sm text-white font-bold">{scoutReportData.venueBreakdown.home.matches} matches</div>
                            <div className="text-[10px]"><span className="text-emerald-400">{scoutReportData.venueBreakdown.home.wins}W</span> <span className="text-rose-400">{scoutReportData.venueBreakdown.home.losses}L</span></div>
                          </div>
                          <div className="bg-[#0f0f1a] rounded-lg p-3 text-center">
                            <div className="text-[10px] text-gray-500 uppercase mb-1">Away</div>
                            <div className="text-sm text-white font-bold">{scoutReportData.venueBreakdown.away.matches} matches</div>
                            <div className="text-[10px]"><span className="text-emerald-400">{scoutReportData.venueBreakdown.away.wins}W</span> <span className="text-rose-400">{scoutReportData.venueBreakdown.away.losses}L</span></div>
                          </div>
                        </div>
                      </div>

                      {/* Top Performers */}
                      {scoutReportData.topPerformers?.length > 0 && (
                        <div className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
                          <h3 className="text-xs text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1.5"><Star className="w-3.5 h-3.5" /> Key Players vs {scoutReportData.opponent}</h3>
                          <div className="space-y-1.5">
                            {scoutReportData.topPerformers.map((p: any) => (
                              <div key={p.name} className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#0f0f1a]">
                                <span className="text-sm text-white">{p.name}</span>
                                <div className="flex items-center gap-2 text-[10px]">
                                  {p.goals > 0 && <span className="text-emerald-400 font-bold">{p.goals}G</span>}
                                  {p.assists > 0 && <span className="text-blue-400 font-bold">{p.assists}A</span>}
                                  <span className="text-gray-600">{p.matches} apps</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Recent Results */}
                      {scoutReportData.recentMatches?.length > 0 && (
                        <div className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
                          <h3 className="text-xs text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Recent Meetings</h3>
                          <div className="space-y-1.5">
                            {scoutReportData.recentMatches.map((m: any, i: number) => (
                              <div key={i} className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#0f0f1a]">
                                <div className="flex items-center gap-2">
                                  <span className={cn('text-[10px] font-bold px-1.5 py-0.5 rounded', m.result === 'W' ? 'bg-emerald-500/20 text-emerald-400' : m.result === 'L' ? 'bg-rose-500/20 text-rose-400' : 'bg-gray-700/50 text-gray-400')}>{m.result}</span>
                                  <span className="text-sm font-bold" style={{ color: theme.primary }}>{m.score}</span>
                                </div>
                                <div className="flex items-center gap-2 text-[10px] text-gray-500">
                                  <span>{m.competition}</span>
                                  <span>{m.venue}</span>
                                  {m.date && <span>{new Date(m.date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit' })}</span>}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {scoutReportData && !scoutReportData.hasHistory && (
                    <div className="text-center py-8">
                      <Search className="w-8 h-8 text-gray-600 mx-auto mb-2" />
                      <p className="text-sm text-gray-500">No previous matches against {scoutReportData.opponent || 'this opponent'}</p>
                    </div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ============================================================ */}
        {/* FEATURE: Season Comparison Modal */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showSeasonComparison && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowSeasonComparison(false)}>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-3xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="p-4 sm:p-6 border-b border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-purple-500/20">
                      <BarChart3 className="w-5 h-5 text-purple-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-white">Compare Seasons</h2>
                      <p className="text-xs text-gray-500">Select 2-3 seasons to compare</p>
                    </div>
                  </div>
                  <button onClick={() => setShowSeasonComparison(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                </div>

                {/* Season selector */}
                <div className="p-4 sm:p-6 border-b border-gray-800">
                  <div className="flex flex-wrap gap-2 mb-3">
                    {seasons.map(s => {
                      const isSelected = comparisonSeasonIds.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          onClick={() => {
                            if (isSelected) setComparisonSeasonIds(prev => prev.filter(id => id !== s.id));
                            else if (comparisonSeasonIds.length < 3) setComparisonSeasonIds(prev => [...prev, s.id]);
                          }}
                          className={cn('text-xs px-3 py-1.5 rounded-lg border transition-colors', isSelected ? 'border-purple-500 bg-purple-500/20 text-purple-300' : 'border-gray-700 bg-[#12121c] text-gray-400 hover:border-gray-600')}
                        >
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                  <Button
                    size="sm" className="text-xs"
                    style={{ backgroundColor: theme.primary }}
                    onClick={() => { if (comparisonSeasonIds.length >= 2) fetchSeasonComparison(comparisonSeasonIds); }}
                    disabled={comparisonSeasonIds.length < 2 || loadingComparison}
                  >
                    {loadingComparison ? <RefreshCw className="w-3.5 h-3.5 animate-spin mr-1" /> : null}
                    Compare {comparisonSeasonIds.length} Seasons
                  </Button>
                </div>

                {/* Comparison results */}
                {seasonComparisonData?.seasons && (
                  <div className="p-4 sm:p-6 space-y-4 max-h-[60vh] overflow-y-auto">
                    {/* Record comparison table */}
                    <div className="bg-[#12121c] rounded-xl border border-gray-800 overflow-x-auto">
                      <table className="w-full text-sm min-w-[320px]">
                        <thead>
                          <tr className="border-b border-gray-800">
                            <th className="text-left p-2 sm:p-3 text-gray-500 text-[10px] sm:text-xs">Stat</th>
                            {seasonComparisonData.seasons.map((s: any) => (
                              <th key={s.id} className="p-2 sm:p-3 text-center text-[10px] sm:text-xs font-bold" style={{ color: s.teamColor || theme.primary }}>{s.name}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-800/50">
                          {[
                            { label: 'Matches', key: 'totalMatches', from: 'record' },
                            { label: 'Wins', key: 'wins', from: 'record' },
                            { label: 'Draws', key: 'draws', from: 'record' },
                            { label: 'Losses', key: 'losses', from: 'record' },
                            { label: 'Win Rate', key: 'winRate', from: 'record', suffix: '%' },
                            { label: 'Goals For', key: 'goalsFor', from: 'record' },
                            { label: 'Goals Against', key: 'goalsAgainst', from: 'record' },
                            { label: 'Clean Sheets', key: 'cleanSheets', from: 'record' },
                            { label: 'Avg Possession', key: 'avgPossession', from: 'stats', suffix: '%' },
                            { label: 'Avg xG', key: 'avgXg', from: 'stats' },
                            { label: 'Avg Pass Accuracy', key: 'avgPassAccuracy', from: 'stats', suffix: '%' },
                          ].map(stat => {
                            const values = seasonComparisonData.seasons.map((s: any) => s[stat.from]?.[stat.key] ?? 0);
                            const bestIdx = stat.key === 'goalsAgainst' || stat.key === 'losses'
                              ? values.indexOf(Math.min(...values))
                              : values.indexOf(Math.max(...values));
                            return (
                              <tr key={stat.key}>
                                <td className="p-3 text-gray-400 text-xs">{stat.label}</td>
                                {seasonComparisonData.seasons.map((s: any, i: number) => {
                                  const val = s[stat.from]?.[stat.key] ?? 0;
                                  return (
                                    <td key={s.id} className={cn('p-3 text-center font-bold', i === bestIdx ? 'text-emerald-400' : 'text-white')}>
                                      {val}{stat.suffix || ''}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Top performers */}
                    <div className="bg-[#12121c] rounded-xl border border-gray-800 p-3 sm:p-4">
                      <h3 className="text-xs text-gray-400 uppercase tracking-wider mb-3">Top Performers</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
                        {seasonComparisonData.seasons.map((s: any) => (
                          <div key={s.id} className="bg-[#0f0f1a] rounded-lg p-3">
                            <div className="text-[10px] font-bold mb-2" style={{ color: s.teamColor || theme.primary }}>{s.name}</div>
                            {s.topScorer && <div className="text-xs text-white mb-1">Top Scorer: <span className="text-emerald-400 font-bold">{s.topScorer.name} ({s.topScorer.goals}G)</span></div>}
                            {s.topAssister && <div className="text-xs text-white">Top Assister: <span className="text-blue-400 font-bold">{s.topAssister.name} ({s.topAssister.assists}A)</span></div>}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Points progression chart */}
                    {seasonComparisonData.seasons[0]?.pointsProgression?.length > 0 && (
                      <div className="bg-[#12121c] rounded-xl border border-gray-800 p-4">
                        <h3 className="text-xs text-gray-400 uppercase tracking-wider mb-3">Points Progression</h3>
                        <ResponsiveContainer width="100%" height={200}>
                          <BarChart data={(() => {
                            const maxMatches = Math.max(...seasonComparisonData.seasons.map((s: any) => s.pointsProgression.length));
                            const data: any[] = [];
                            for (let i = 0; i < maxMatches; i++) {
                              const point: any = { matchNumber: i + 1 };
                              seasonComparisonData.seasons.forEach((s: any, idx: number) => {
                                point[`season_${idx}`] = s.pointsProgression[i]?.points ?? null;
                              });
                              data.push(point);
                            }
                            return data;
                          })()}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                            <XAxis dataKey="matchNumber" tick={{ fontSize: 10, fill: chartAxisFill }} />
                            <YAxis tick={{ fontSize: 10, fill: chartAxisFill }} />
                            <RechartsTooltip contentStyle={{ backgroundColor: '#0a0a15', border: '1px solid #1f2937', borderRadius: 8, fontSize: 12 }} />
                            {seasonComparisonData.seasons.map((s: any, idx: number) => {
                              const colors = ['#8b5cf6', '#10b981', '#f59e0b'];
                              return <Bar key={s.id} dataKey={`season_${idx}`} name={s.name} fill={colors[idx] || '#6b7280'} radius={[2, 2, 0, 0]} />;
                            })}
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ============================================================ */}
        {/* FEATURE: Competition Analysis Modal */}
        <AnimatePresence>
          {showCompetitionAnalysis && matches.length > 0 && (() => {
            // Group matches by competition
            const compMap: Record<string, { matches: number; wins: number; draws: number; losses: number; gf: number; ga: number; poss: number; possCount: number; xg: number; xgCount: number; cs: number }> = {};
            matches.forEach(m => {
              const comp = m.competition || 'Unknown';
              if (!compMap[comp]) compMap[comp] = { matches: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, poss: 0, possCount: 0, xg: 0, xgCount: 0, cs: 0 };
              compMap[comp].matches++;
              compMap[comp].gf += m.goals_for;
              compMap[comp].ga += m.goals_against;
              if (m.goals_for > m.goals_against) compMap[comp].wins++;
              else if (m.goals_for === m.goals_against) compMap[comp].draws++;
              else compMap[comp].losses++;
              if (m.goals_against === 0) compMap[comp].cs++;
              if (m.possession > 0) { compMap[comp].poss += m.possession; compMap[comp].possCount++; }
              if (m.xg > 0) { compMap[comp].xg += m.xg; compMap[comp].xgCount++; }
            });
            const comps = Object.entries(compMap).sort((a, b) => b[1].matches - a[1].matches);
            return (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-2 sm:p-4" onClick={() => setShowCompetitionAnalysis(false)}>
                <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-xl max-h-[85vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
                  <div className="p-4 border-b border-gray-800 flex items-center justify-between flex-shrink-0">
                    <div className="flex items-center gap-2">
                      <BarChart3 className="w-5 h-5" style={{ color: theme.primary }} />
                      <h2 className="text-lg font-bold text-white">Competition Analysis</h2>
                    </div>
                    <button onClick={() => setShowCompetitionAnalysis(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                  </div>
                  <div className="p-4 overflow-y-auto space-y-4">
                    {comps.map(([comp, data]) => {
                      const winRate = data.matches > 0 ? (data.wins / data.matches * 100) : 0;
                      const avgGF = data.matches > 0 ? (data.gf / data.matches) : 0;
                      const avgGA = data.matches > 0 ? (data.ga / data.matches) : 0;
                      const avgPoss = data.possCount > 0 ? (data.poss / data.possCount) : 0;
                      const avgXg = data.xgCount > 0 ? (data.xg / data.xgCount) : 0;
                      const compTheme = getCompetitionTheme(comp);
                      return (
                        <button key={comp} type="button"
                          className="bg-[#12121c] rounded-xl border border-gray-800 p-4 text-left w-full hover:border-gray-600 transition-colors"
                          onClick={() => { setSelectedCompetition(comp); setShowCompetitionAnalysis(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                        >
                          <div className="flex items-center justify-between mb-3">
                            <span className={cn("text-sm font-bold", compTheme.color)}>{comp}</span>
                            <span className="text-xs text-gray-500">{data.matches} matches</span>
                          </div>
                          <div className="grid grid-cols-3 gap-2 mb-3">
                            <div className="text-center">
                              <span className={cn("text-lg font-bold", winRate >= 60 ? 'text-emerald-400' : winRate >= 40 ? 'text-amber-400' : 'text-rose-400')}>{winRate.toFixed(0)}%</span>
                              <p className="text-[9px] text-gray-500 uppercase">Win Rate</p>
                            </div>
                            <div className="text-center">
                              <span className="text-lg font-bold text-white">{data.gf}:{data.ga}</span>
                              <p className="text-[9px] text-gray-500 uppercase">Goals</p>
                            </div>
                            <div className="text-center">
                              <span className="text-lg font-bold text-white">{data.cs}</span>
                              <p className="text-[9px] text-gray-500 uppercase">Clean Sheets</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 mb-2">
                            <div className="flex-1 bg-gray-800 rounded-full h-2 overflow-hidden">
                              <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${(data.wins / data.matches) * 100}%` }} />
                            </div>
                            <div className="flex gap-1 text-[10px]">
                              <span className="text-emerald-400">{data.wins}W</span>
                              <span className="text-gray-400">{data.draws}D</span>
                              <span className="text-rose-400">{data.losses}L</span>
                            </div>
                          </div>
                          <div className="grid grid-cols-4 gap-2">
                            {[
                              { label: 'Avg GF', value: avgGF.toFixed(1) },
                              { label: 'Avg GA', value: avgGA.toFixed(1) },
                              { label: 'Avg Poss', value: avgPoss > 0 ? `${avgPoss.toFixed(1)}%` : '-' },
                              { label: 'Avg xG', value: avgXg > 0 ? avgXg.toFixed(2) : '-' },
                            ].map(s => (
                              <div key={s.label} className="text-center bg-[#0a0a15] rounded-lg p-1.5 border border-gray-800/30">
                                <div className="text-[8px] text-gray-500 uppercase">{s.label}</div>
                                <div className="text-xs font-bold text-white">{s.value}</div>
                              </div>
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              </motion.div>
            );
          })()}
        </AnimatePresence>

        {/* FEATURE: Export & Share Modal */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showExportModal && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-2 sm:p-4" onClick={() => setShowExportModal(false)}>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="p-4 sm:p-6 border-b border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-emerald-500/20">
                      <FileImage className="w-5 h-5 text-emerald-400" />
                    </div>
                    <h2 className="text-lg font-bold text-white">Export & Share</h2>
                  </div>
                  <button onClick={() => setShowExportModal(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                </div>
                <div className="p-4 sm:p-6 space-y-3">
                  <button
                    onClick={() => { exportSeasonCSV(); setShowExportModal(false); }}
                    className="w-full bg-[#12121c] border border-gray-800 hover:border-gray-700 rounded-xl p-4 text-left transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-emerald-500/20 rounded-lg"><Download className="w-4 h-4 text-emerald-400" /></div>
                      <div>
                        <div className="text-sm font-semibold text-white">Export Matches as CSV</div>
                        <div className="text-[10px] text-gray-500">Spreadsheet-compatible match data</div>
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={() => { exportSeasonJSON(); setShowExportModal(false); }}
                    className="w-full bg-[#12121c] border border-gray-800 hover:border-gray-700 rounded-xl p-4 text-left transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-blue-500/20 rounded-lg"><Download className="w-4 h-4 text-blue-400" /></div>
                      <div>
                        <div className="text-sm font-semibold text-white">Export Season Stats as JSON</div>
                        <div className="text-[10px] text-gray-500">Full season data with player stats</div>
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={() => { exportAsImage('season-stats-area', `${selectedSeason?.name || 'season'}_stats`); setShowExportModal(false); }}
                    className="w-full bg-[#12121c] border border-gray-800 hover:border-gray-700 rounded-xl p-4 text-left transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-purple-500/20 rounded-lg"><FileImage className="w-4 h-4 text-purple-400" /></div>
                      <div>
                        <div className="text-sm font-semibold text-white">Export Stats as SVG</div>
                        <div className="text-[10px] text-gray-500">Visual snapshot of current view</div>
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={() => {
                      if (!selectedSeason || !teamStats) return;
                      const wins = matches.filter(m => m.goals_for > m.goals_against).length;
                      const draws = matches.filter(m => m.goals_for === m.goals_against).length;
                      const losses = matches.filter(m => m.goals_for < m.goals_against).length;
                      const gf = matches.reduce((a, m) => a + m.goals_for, 0);
                      const ga = matches.reduce((a, m) => a + m.goals_against, 0);
                      const topScorer = [...playerStats].sort((a, b) => b.goals - a.goals)[0];
                      const canvas = document.createElement('canvas');
                      canvas.width = 1080;
                      canvas.height = 1080;
                      const ctx = canvas.getContext('2d')!;
                      // Background
                      const grad = ctx.createLinearGradient(0, 0, 0, 1080);
                      grad.addColorStop(0, '#0a0a15');
                      grad.addColorStop(1, '#12121c');
                      ctx.fillStyle = grad;
                      ctx.fillRect(0, 0, 1080, 1080);
                      // Accent bar
                      ctx.fillStyle = theme.primary;
                      ctx.fillRect(0, 0, 1080, 8);
                      // Team & Season
                      ctx.fillStyle = '#ffffff';
                      ctx.font = 'bold 48px system-ui';
                      ctx.textAlign = 'center';
                      ctx.fillText(selectedSeason.team_name || 'My Team', 540, 100);
                      ctx.fillStyle = '#9ca3af';
                      ctx.font = '28px system-ui';
                      ctx.fillText(selectedSeason.name, 540, 145);
                      // Record
                      ctx.fillStyle = theme.primary;
                      ctx.font = 'bold 72px system-ui';
                      ctx.fillText(`${wins}W  ${draws}D  ${losses}L`, 540, 260);
                      // Goals
                      ctx.fillStyle = '#ffffff';
                      ctx.font = 'bold 36px system-ui';
                      ctx.fillText(`${gf} goals scored · ${ga} conceded`, 540, 330);
                      // Stats grid
                      const stats = [
                        { label: 'MATCHES', value: String(matches.length) },
                        { label: 'WIN RATE', value: `${(wins / matches.length * 100).toFixed(0)}%` },
                        { label: 'CLEAN SHEETS', value: String(matches.filter(m => m.goals_against === 0).length) },
                        { label: 'AVG POSSESSION', value: teamStats.average_possession ? `${teamStats.average_possession}%` : '-' },
                        { label: 'AVG XG', value: teamStats.xg || '-' },
                        { label: 'PASS ACCURACY', value: teamStats.avg_pass_accuracy ? `${teamStats.avg_pass_accuracy}%` : '-' },
                      ];
                      stats.forEach((s, i) => {
                        const col = i % 3;
                        const row = Math.floor(i / 3);
                        const x = 120 + col * 300;
                        const y = 420 + row * 140;
                        ctx.fillStyle = '#1e1e30';
                        ctx.beginPath();
                        ctx.roundRect(x, y, 260, 110, 12);
                        ctx.fill();
                        ctx.fillStyle = '#6b7280';
                        ctx.font = '16px system-ui';
                        ctx.textAlign = 'center';
                        ctx.fillText(s.label, x + 130, y + 35);
                        ctx.fillStyle = '#ffffff';
                        ctx.font = 'bold 40px system-ui';
                        ctx.fillText(s.value, x + 130, y + 85);
                      });
                      // Top scorer
                      if (topScorer) {
                        ctx.fillStyle = '#374151';
                        ctx.fillRect(120, 730, 840, 1);
                        ctx.fillStyle = '#9ca3af';
                        ctx.font = '20px system-ui';
                        ctx.textAlign = 'center';
                        ctx.fillText('TOP SCORER', 540, 775);
                        ctx.fillStyle = '#10b981';
                        ctx.font = 'bold 36px system-ui';
                        ctx.fillText(`${topScorer.name} — ${topScorer.goals} goals`, 540, 825);
                      }
                      // Footer
                      ctx.fillStyle = '#374151';
                      ctx.font = '18px system-ui';
                      ctx.fillText('FM Stats Tracker', 540, 1040);
                      // Download
                      canvas.toBlob(blob => {
                        if (!blob) return;
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement('a');
                        link.download = `${selectedSeason.name}_stats_card.png`;
                        link.href = url;
                        link.click();
                        URL.revokeObjectURL(url);
                      }, 'image/png');
                      setShowExportModal(false);
                    }}
                    className="w-full bg-[#12121c] border border-gray-800 hover:border-gray-700 rounded-xl p-4 text-left transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-pink-500/20 rounded-lg"><Camera className="w-4 h-4 text-pink-400" /></div>
                      <div>
                        <div className="text-sm font-semibold text-white">Share Card (Instagram-Style)</div>
                        <div className="text-[10px] text-gray-500">1080×1080 PNG with season highlights</div>
                      </div>
                    </div>
                  </button>
                  <div className="border-t border-gray-800 pt-3">
                    <button
                      onClick={async () => {
                        try {
                          const res = await fetch('/api/export');
                          const data = await res.json();
                          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                          const url = URL.createObjectURL(blob);
                          const link = document.createElement('a');
                          link.download = `fm_full_backup_${new Date().toISOString().slice(0, 10)}.json`;
                          link.href = url;
                          link.click();
                          URL.revokeObjectURL(url);
                          setShowExportModal(false);
                        } catch (e) { console.error('Export failed:', e); }
                      }}
                      className="w-full bg-[#12121c] border border-gray-800 hover:border-gray-700 rounded-xl p-4 text-left transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-amber-500/20 rounded-lg"><Download className="w-4 h-4 text-amber-400" /></div>
                        <div>
                          <div className="text-sm font-semibold text-white">Full Database Backup</div>
                          <div className="text-[10px] text-gray-500">Export all seasons, matches, and player data</div>
                        </div>
                      </div>
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ============================================================ */}
        {/* FEATURE: Google Drive Upload Modal */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showGoogleDriveModal && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-2 sm:p-4" onClick={() => setShowGoogleDriveModal(false)}>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="p-4 sm:p-6 border-b border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-blue-500/20">
                      <Upload className="w-5 h-5 text-blue-400" />
                    </div>
                    <h2 className="text-lg font-bold text-white">Google Drive Import</h2>
                  </div>
                  <button onClick={() => setShowGoogleDriveModal(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                </div>
                <div className="p-4 sm:p-6">
                  <div className="text-center py-8">
                    <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-gradient-to-br from-blue-500/20 to-green-500/20 border border-gray-800 flex items-center justify-center">
                      <svg className="w-8 h-8" viewBox="0 0 87.3 78" xmlns="http://www.w3.org/2000/svg">
                        <path d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z" fill="#0066DA"/>
                        <path d="M43.65 25L29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0-1.2 4.5h27.5z" fill="#00AC47"/>
                        <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.85L73.55 76.8z" fill="#EA4335"/>
                        <path d="M43.65 25L57.4 1.2C56.05.4 54.5 0 52.85 0H34.4c-1.65 0-3.2.45-4.5 1.2L43.65 25z" fill="#00832D"/>
                        <path d="M59.85 53h-32.2L13.9 76.8c1.35.8 2.9 1.2 4.5 1.2h22.5c1.65 0 3.2-.45 4.5-1.2L59.85 53z" fill="#2684FC"/>
                        <path d="M73.4 26.5l-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25l16.2 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#FFBA00"/>
                      </svg>
                    </div>
                    <h3 className="text-lg font-bold text-white mb-2">Connect Google Drive</h3>
                    <p className="text-sm text-gray-400 mb-6 max-w-xs mx-auto">
                      To import screenshots from Google Drive, you need to set up Google API credentials. Add the following to your <code className="text-xs bg-gray-800 px-1.5 py-0.5 rounded">.env.local</code>:
                    </p>
                    <div className="bg-[#12121c] rounded-xl border border-gray-800 p-4 text-left mb-4">
                      <code className="text-xs text-gray-300 block whitespace-pre-line">
{`GOOGLE_CLIENT_ID=your_client_id
GOOGLE_API_KEY=your_api_key`}
                      </code>
                    </div>
                    <p className="text-[10px] text-gray-600 mb-4">
                      Get credentials from the <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">Google Cloud Console</a>. Enable the Google Drive API and Google Picker API.
                    </p>
                    <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-3">
                      <p className="text-xs text-amber-400">This feature requires Google Cloud project setup. Once configured, you'll be able to browse and select screenshots directly from your Google Drive.</p>
                    </div>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Image Lightbox Modal */}
        <AnimatePresence>
          {lightboxImage && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/80 z-[60] flex items-center justify-center p-2 sm:p-4 cursor-pointer"
              onClick={() => setLightboxImage(null)}
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="relative max-w-full max-h-full"
                onClick={e => e.stopPropagation()}
              >
                <img
                  src={lightboxImage}
                  alt="Full size preview"
                  className="max-w-[95vw] max-h-[90vh] rounded-lg shadow-2xl object-contain"
                />
                <button
                  onClick={() => setLightboxImage(null)}
                  className="absolute -top-3 -right-3 bg-gray-800 hover:bg-gray-700 rounded-full p-2 shadow-lg border border-gray-600 text-gray-300 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

      </main>

      {/* ============================================================ */}
      {/* FEATURE: Goal Partnerships Modal (Option 7) */}
      {/* ============================================================ */}
      <AnimatePresence>
        {showGoalPartnerships && goalPartnershipsData && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowGoalPartnerships(false)}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-2xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <GitBranch className="w-5 h-5" style={{ color: theme.primary }} />
                  Goal Partnerships
                </h3>
                <button onClick={() => setShowGoalPartnerships(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
              </div>
              <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
                {goalPartnershipsData.partnerships?.length > 0 ? (
                  <>
                    <p className="text-xs text-gray-500 uppercase tracking-wider font-semibold">Top Combinations (Assister → Scorer)</p>
                    <div className="space-y-2">
                      {goalPartnershipsData.partnerships.slice(0, 20).map((p: any, i: number) => (
                        <div key={i} className="flex items-center gap-3 bg-[#12121c] rounded-lg p-3 border border-gray-800/50">
                          <span className="text-xs font-bold text-gray-500 w-6">#{i + 1}</span>
                          <span className="text-sm text-blue-400 font-medium">{p.assister_name}</span>
                          <span className="text-gray-600">→</span>
                          <span className="text-sm text-emerald-400 font-medium">{p.scorer_name}</span>
                          <span className="ml-auto text-lg font-bold text-white">{p.count}</span>
                          <span className="text-[10px] text-gray-500">goals</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="text-center py-8 text-gray-500">
                    <GitBranch className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    <p className="text-sm">No assist data yet</p>
                    <p className="text-xs mt-1">Edit goal events to add assist information</p>
                  </div>
                )}
                {goalPartnershipsData.unassisted?.length > 0 && (
                  <>
                    <p className="text-xs text-gray-500 uppercase tracking-wider font-semibold mt-6">Unassisted Goals</p>
                    <div className="grid grid-cols-2 gap-2">
                      {goalPartnershipsData.unassisted.slice(0, 10).map((u: any, i: number) => (
                        <div key={i} className="flex items-center justify-between bg-[#12121c] rounded-lg px-3 py-2 border border-gray-800/50">
                          <span className="text-sm text-gray-300">{u.scorer_name}</span>
                          <span className="text-sm font-bold text-white">{u.count}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ============================================================ */}
      {/* FEATURE: Player Cross-Season Comparison Modal (Option 9) */}
      {/* ============================================================ */}
      <AnimatePresence>
        {showPlayerComparison && playerComparisonData && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowPlayerComparison(false)}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-3xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <TrendingUp className="w-5 h-5" style={{ color: theme.primary }} />
                  {playerComparisonData.playerName} — Season by Season
                </h3>
                <button onClick={() => setShowPlayerComparison(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
              </div>
              <div className="p-5 space-y-6 max-h-[75vh] overflow-y-auto">
                {/* Stats table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-gray-500 text-xs uppercase tracking-wider border-b border-gray-800">
                        <th className="text-left py-2 pr-3">Season</th>
                        <th className="text-center py-2 px-2">Apps</th>
                        <th className="text-center py-2 px-2">Goals</th>
                        <th className="text-center py-2 px-2">Assists</th>
                        <th className="text-center py-2 px-2">G+A</th>
                        <th className="text-center py-2 px-2">Rating</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-800/50">
                      {playerComparisonData.seasons.map((s: any) => (
                        <tr key={s.season_id} className="hover:bg-gray-800/30">
                          <td className="text-gray-300 py-2 pr-3 font-medium">{s.season_name}</td>
                          <td className="text-center text-white py-2">{s.matches}</td>
                          <td className="text-center text-emerald-400 font-bold py-2">{s.goals}</td>
                          <td className="text-center text-blue-400 font-bold py-2">{s.assists}</td>
                          <td className="text-center text-amber-400 font-bold py-2">{s.goals + s.assists}</td>
                          <td className="text-center text-white py-2">{s.avg_rating ? s.avg_rating.toFixed(2) : '-'}</td>
                        </tr>
                      ))}
                      {/* Totals row */}
                      <tr className="border-t-2 border-gray-700 bg-gray-800/20 font-bold">
                        <td className="text-white py-2 pr-3">Total</td>
                        <td className="text-center text-white py-2">{playerComparisonData.seasons.reduce((a: number, s: any) => a + s.matches, 0)}</td>
                        <td className="text-center text-emerald-400 py-2">{playerComparisonData.seasons.reduce((a: number, s: any) => a + s.goals, 0)}</td>
                        <td className="text-center text-blue-400 py-2">{playerComparisonData.seasons.reduce((a: number, s: any) => a + s.assists, 0)}</td>
                        <td className="text-center text-amber-400 py-2">{playerComparisonData.seasons.reduce((a: number, s: any) => a + s.goals + s.assists, 0)}</td>
                        <td className="text-center text-white py-2">
                          {(() => { const rated = playerComparisonData.seasons.filter((s: any) => s.avg_rating); return rated.length > 0 ? (rated.reduce((a: number, s: any) => a + s.avg_rating * s.matches, 0) / rated.reduce((a: number, s: any) => a + s.matches, 0)).toFixed(2) : '-'; })()}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                {/* Goals+Assists chart across seasons */}
                {playerComparisonData.seasons.length > 1 && (
                  <div className="h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={playerComparisonData.seasons} margin={{ top: 10, right: 10, left: -15, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                        <XAxis dataKey="season_name" tick={{ fill: chartAxisFill, fontSize: 10 }} tickLine={false} axisLine={false} />
                        <YAxis tick={{ fill: chartAxisFill, fontSize: 10 }} tickLine={false} axisLine={false} />
                        <RechartsTooltip contentStyle={chartTooltipStyle} />
                        <Bar dataKey="goals" stackId="a" fill="#10b981" name="Goals" radius={[0, 0, 0, 0]} />
                        <Bar dataKey="assists" stackId="a" fill="#3b82f6" name="Assists" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ============================================================ */}
      {/* FEATURE: What If Simulator Modal (Option 15) */}
      {/* ============================================================ */}
      <AnimatePresence>
        {showWhatIf && selectedSeason && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowWhatIf(false)}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-2xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Sparkles className="w-5 h-5" style={{ color: theme.primary }} />
                  What If Simulator
                </h3>
                <button onClick={() => setShowWhatIf(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
              </div>
              <div className="p-5 max-h-[75vh] overflow-y-auto">
                {(() => {
                  const currentWins = matches.filter(m => m.goals_for > m.goals_against).length;
                  const currentDraws = matches.filter(m => m.goals_for === m.goals_against).length;
                  const currentLosses = matches.filter(m => m.goals_for < m.goals_against).length;
                  const currentPoints = currentWins * 3 + currentDraws;

                  let simWins = currentWins, simDraws = currentDraws, simLosses = currentLosses;
                  matches.forEach(m => {
                    const change = whatIfChanges[m.id];
                    if (!change) return;
                    const origResult = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                    if (origResult === change) return;
                    // Remove original
                    if (origResult === 'W') simWins--;
                    else if (origResult === 'D') simDraws--;
                    else simLosses--;
                    // Add new
                    if (change === 'W') simWins++;
                    else if (change === 'D') simDraws++;
                    else simLosses++;
                  });
                  const simPoints = simWins * 3 + simDraws;
                  const pointsDiff = simPoints - currentPoints;

                  return (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-3 mb-4">
                        <div className="bg-[#12121c] rounded-lg p-3 text-center border border-gray-800">
                          <div className="text-[10px] text-gray-500 uppercase">Current Points</div>
                          <div className="text-xl font-bold text-white">{currentPoints}</div>
                          <div className="text-xs text-gray-500">{currentWins}W {currentDraws}D {currentLosses}L</div>
                        </div>
                        <div className="bg-[#12121c] rounded-lg p-3 text-center border border-gray-800">
                          <div className="text-[10px] text-gray-500 uppercase">Simulated Points</div>
                          <div className="text-xl font-bold text-white">{simPoints}</div>
                          <div className="text-xs text-gray-500">{simWins}W {simDraws}D {simLosses}L</div>
                          {pointsDiff !== 0 && (
                            <div className={`text-xs font-bold mt-1 ${pointsDiff > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {pointsDiff > 0 ? '+' : ''}{pointsDiff} pts
                            </div>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-gray-500">Click on a result to change it:</p>
                      <div className="space-y-1 max-h-96 overflow-y-auto">
                        {matches.map(m => {
                          const origResult = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                          const change = whatIfChanges[m.id];
                          const activeResult = change || origResult;
                          return (
                            <div key={m.id} className={cn("flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg border transition-colors", change ? 'bg-amber-500/5 border-amber-500/20' : 'bg-[#12121c] border-gray-800/50')}>
                              <span className="text-[9px] sm:text-[10px] text-gray-500 w-12 sm:w-16 flex-shrink-0">{m.match_date ? new Date(m.match_date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—'}</span>
                              <span className="text-[10px] sm:text-xs text-gray-300 flex-1 truncate">{m.opponent}</span>
                              <span className="text-[10px] sm:text-xs font-bold text-white">{m.goals_for}-{m.goals_against}</span>
                              <div className="flex gap-0.5 sm:gap-1">
                                {(['W', 'D', 'L'] as const).map(r => (
                                  <button key={r}
                                    className={cn("w-6 h-6 sm:w-7 sm:h-7 rounded text-[10px] sm:text-xs font-bold border transition-colors",
                                      activeResult === r
                                        ? (r === 'W' ? 'bg-emerald-500/30 border-emerald-500/50 text-emerald-400' : r === 'L' ? 'bg-rose-500/30 border-rose-500/50 text-rose-400' : 'bg-gray-600/30 border-gray-500/50 text-gray-300')
                                        : 'bg-gray-800/30 border-gray-700/30 text-gray-600 hover:text-gray-400'
                                    )}
                                    onClick={() => {
                                      const newChanges = { ...whatIfChanges };
                                      if (r === origResult) delete newChanges[m.id];
                                      else newChanges[m.id] = r;
                                      setWhatIfChanges(newChanges);
                                    }}
                                  >
                                    {r}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {Object.keys(whatIfChanges).length > 0 && (
                        <button className="w-full text-xs text-gray-500 hover:text-white py-2 transition-colors" onClick={() => setWhatIfChanges({})}>
                          Reset all changes
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Theme toggle removed from here - moved to header */}

        {/* ============================================================ */}
        {/* FEATURE: Hot Players Modal */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showHotPlayers && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowHotPlayers(false)}>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-2xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="p-4 sm:p-6 border-b border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-orange-500/20">
                      <Flame className="w-5 h-5 text-orange-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-white">Hot Players</h2>
                      <p className="text-xs text-gray-500">Players on fire in the last 5 matches</p>
                    </div>
                  </div>
                  <button onClick={() => setShowHotPlayers(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                </div>
                <div className="p-4 sm:p-6 space-y-3 max-h-[70vh] overflow-y-auto">
                  {(() => {
                    const sortedMatches = [...matches].sort((a, b) => new Date(b.match_date).getTime() - new Date(a.match_date).getTime());
                    const last5 = sortedMatches.slice(0, 5);
                    if (last5.length === 0) return <p className="text-sm text-gray-500 text-center py-8">No matches yet</p>;

                    const playerMap: Record<string, { name: string; ratings: number[]; goals: number; assists: number; matchesWithContribution: number; position?: string | null }> = {};
                    last5.forEach(m => {
                      (m.player_stats || []).forEach(ps => {
                        if (!playerMap[ps.name]) playerMap[ps.name] = { name: ps.name, ratings: [], goals: 0, assists: 0, matchesWithContribution: 0, position: null };
                        const entry = playerMap[ps.name];
                        if (ps.rating && ps.rating > 0) entry.ratings.push(ps.rating);
                        entry.goals += ps.goals || 0;
                        entry.assists += ps.assists || 0;
                        if ((ps.goals || 0) > 0 || (ps.assists || 0) > 0) entry.matchesWithContribution++;
                      });
                    });

                    // Attach position from playerStats
                    playerStats.forEach(ps => {
                      if (playerMap[ps.name]) playerMap[ps.name].position = ps.position;
                    });

                    const hotPlayers = Object.values(playerMap).filter(p => {
                      const avgRating = p.ratings.length > 0 ? p.ratings.reduce((a, b) => a + b, 0) / p.ratings.length : 0;
                      return avgRating >= 7.0 || p.matchesWithContribution >= 3;
                    }).map(p => {
                      const avgRating = p.ratings.length > 0 ? +(p.ratings.reduce((a, b) => a + b, 0) / p.ratings.length).toFixed(1) : 0;
                      const heatScore = (avgRating * 10) + (p.goals * 5) + (p.assists * 3);
                      return { ...p, avgRating, heatScore: +heatScore.toFixed(1) };
                    }).sort((a, b) => b.heatScore - a.heatScore).slice(0, 10);

                    if (hotPlayers.length === 0) return <p className="text-sm text-gray-500 text-center py-8">No hot players right now</p>;

                    return hotPlayers.map((player, idx) => (
                      <div key={player.name} className="bg-[#12121c] border border-gray-800 rounded-xl p-4 hover:border-gray-600 transition-colors cursor-pointer"
                        onClick={() => { setShowHotPlayers(false); navigateToPlayer(player.name); }}>
                        <div className="flex items-center gap-3">
                          <div className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm" style={{ backgroundColor: idx < 3 ? '#f97316' + '30' : '#1a1a2e', color: idx < 3 ? '#f97316' : '#6b7280' }}>
                            {idx < 3 ? <Flame className="w-4 h-4" /> : idx + 1}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-white text-sm truncate">{player.name}</span>
                              {player.position && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded font-bold" style={{ backgroundColor: (POSITION_COLORS[player.position] || '#6b7280') + '20', color: POSITION_COLORS[player.position] || '#6b7280' }}>
                                  {POSITION_LABELS[player.position] || player.position}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-4 mt-1.5">
                              <span className="text-[10px] text-gray-500">
                                Avg Rating: <span className="text-amber-400 font-bold">{player.avgRating}</span>
                                <span className="text-gray-600 mx-1">|</span>
                                <span className="text-emerald-400 font-bold">{player.goals}G</span>{' '}
                                <span className="text-blue-400 font-bold">{player.assists}A</span>
                                <span className="text-gray-600 mx-1">|</span>
                                Contributed in <span className="text-white font-bold">{player.matchesWithContribution}/5</span> matches
                              </span>
                            </div>
                            {/* Mini rating sparkline */}
                            <div className="flex items-end gap-[2px] mt-2 h-5">
                              {player.ratings.map((r, i) => {
                                const height = Math.max(4, (r / 10) * 20);
                                const color = r >= 7.5 ? '#10b981' : r >= 6.5 ? '#f59e0b' : '#ef4444';
                                return <div key={i} className="rounded-sm flex-shrink-0" style={{ width: 6, height, backgroundColor: color }} title={`Rating: ${r}`} />;
                              })}
                            </div>
                          </div>
                          <div className="flex-shrink-0 text-right">
                            <div className="text-lg font-black text-orange-400">{player.heatScore}</div>
                            <div className="text-[10px] text-gray-500">Heat</div>
                          </div>
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ============================================================ */}
        {/* FEATURE: Season Awards Modal */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showSeasonAwards && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowSeasonAwards(false)}>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-2xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="p-4 sm:p-6 border-b border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-amber-500/20">
                      <Award className="w-5 h-5 text-amber-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-white">Season Awards</h2>
                      <p className="text-xs text-gray-500">End-of-season accolades</p>
                    </div>
                  </div>
                  <button onClick={() => setShowSeasonAwards(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                </div>
                <div className="p-4 sm:p-6 space-y-3 max-h-[70vh] overflow-y-auto">
                  {(() => {
                    if (playerStats.length === 0) return <p className="text-sm text-gray-500 text-center py-8">No player data available</p>;

                    const awards: { title: string; playerName: string; stat: string; icon: React.ReactNode }[] = [];

                    // Player of the Season: highest avg rating (min 10 appearances)
                    const ratedPlayers = playerStats.filter(p => p.avg_rating && p.avg_rating > 0 && p.matches_played >= 10);
                    if (ratedPlayers.length > 0) {
                      const best = [...ratedPlayers].sort((a, b) => (b.avg_rating || 0) - (a.avg_rating || 0))[0];
                      awards.push({ title: 'Player of the Season', playerName: best.name, stat: `${(best.avg_rating || 0).toFixed(2)} avg rating (${best.matches_played} apps)`, icon: <Star className="w-5 h-5 text-amber-400" /> });
                    }

                    // Golden Boot
                    const scorers = playerStats.filter(p => p.goals > 0);
                    if (scorers.length > 0) {
                      const top = [...scorers].sort((a, b) => b.goals - a.goals)[0];
                      awards.push({ title: 'Golden Boot', playerName: top.name, stat: `${top.goals} goals in ${top.matches_played} apps`, icon: <Target className="w-5 h-5 text-emerald-400" /> });
                    }

                    // Playmaker
                    const assisters = playerStats.filter(p => p.assists > 0);
                    if (assisters.length > 0) {
                      const top = [...assisters].sort((a, b) => b.assists - a.assists)[0];
                      awards.push({ title: 'Playmaker of the Season', playerName: top.name, stat: `${top.assists} assists in ${top.matches_played} apps`, icon: <Zap className="w-5 h-5 text-blue-400" /> });
                    }

                    // Mr. Consistent: lowest rating std deviation (min 10 apps)
                    const consistentCandidates = playerStats.filter(p => p.matches_played >= 10 && p.avg_rating && p.avg_rating > 0);
                    if (consistentCandidates.length > 0) {
                      const withStdDev = consistentCandidates.map(p => {
                        const ratings: number[] = [];
                        matches.forEach(m => {
                          const ps = (m.player_stats || []).find(s => s.name === p.name);
                          if (ps?.rating && ps.rating > 0) ratings.push(ps.rating);
                        });
                        if (ratings.length < 5) return { ...p, stdDev: 999 };
                        const mean = ratings.reduce((a, b) => a + b, 0) / ratings.length;
                        const variance = ratings.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) / ratings.length;
                        return { ...p, stdDev: Math.sqrt(variance) };
                      }).sort((a, b) => a.stdDev - b.stdDev);
                      if (withStdDev[0].stdDev < 999) {
                        awards.push({ title: 'Mr. Consistent', playerName: withStdDev[0].name, stat: `Most reliable performer — rating varies by only ±${withStdDev[0].stdDev.toFixed(2)} per match (${withStdDev[0].matches_played} apps)`, icon: <Shield className="w-5 h-5 text-purple-400" /> });
                      }
                    }

                    // Best Partnership
                    if (goalPartnershipsData?.partnerships?.length > 0) {
                      const best = goalPartnershipsData.partnerships[0];
                      awards.push({ title: 'Best Partnership', playerName: `${best.assister_name} → ${best.scorer_name}`, stat: `${best.count} goal combinations`, icon: <Users className="w-5 h-5 text-pink-400" /> });
                    }

                    if (awards.length === 0) return <p className="text-sm text-gray-500 text-center py-8">Not enough data for awards (need 10+ appearances)</p>;

                    return awards.map((award, idx) => (
                      <div key={award.title} className="bg-[#12121c] border border-gray-800 rounded-xl p-4 hover:border-gray-600 transition-colors cursor-pointer"
                        onClick={() => {
                          setShowSeasonAwards(false);
                          // Navigate to the first player name (before " → " or " & ")
                          const name = award.playerName.split(/\s[→&]\s/)[0];
                          navigateToPlayer(name);
                        }}>
                        <div className="flex items-center gap-3">
                          <div className="flex-shrink-0 p-2 rounded-lg" style={{ backgroundColor: theme.primary + '20' }}>
                            {award.icon}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-[10px] text-gray-500 uppercase font-semibold tracking-wider">{award.title}</p>
                            <p className="font-bold text-white text-sm truncate">{award.playerName}</p>
                            <p className="text-xs text-gray-400 mt-0.5">{award.stat}</p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-gray-600 shrink-0" />
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ============================================================ */}
        {/* FEATURE: Tactical DNA Modal */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showTacticalDNA && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowTacticalDNA(false)}>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-2xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="p-4 sm:p-6 border-b border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-violet-500/20">
                      <Activity className="w-5 h-5 text-violet-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-white">Tactical DNA</h2>
                      <p className="text-xs text-gray-500">Your team's playing identity</p>
                    </div>
                  </div>
                  <button onClick={() => setShowTacticalDNA(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                </div>
                <div className="p-4 sm:p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                  {(() => {
                    if (matches.length === 0) return <p className="text-sm text-gray-500 text-center py-8">No matches yet</p>;

                    // Playing Style
                    const possMatches = matches.filter(m => m.possession > 0);
                    const avgPossession = possMatches.length > 0 ? +(possMatches.reduce((acc, m) => acc + m.possession, 0) / possMatches.length).toFixed(1) : 0;
                    const playingStyle = avgPossession > 55 ? 'Dominant' : avgPossession >= 45 ? 'Balanced' : 'Counter-Attack';
                    const styleColor = playingStyle === 'Dominant' ? '#10b981' : playingStyle === 'Balanced' ? '#f59e0b' : '#ef4444';

                    // Home vs Away
                    const homeMatches = matches.filter(m => m.venue === 'home' || m.venue === 'Home');
                    const awayMatches = matches.filter(m => m.venue === 'away' || m.venue === 'Away');
                    const homeW = homeMatches.filter(m => m.goals_for > m.goals_against).length;
                    const homeD = homeMatches.filter(m => m.goals_for === m.goals_against).length;
                    const homeL = homeMatches.filter(m => m.goals_for < m.goals_against).length;
                    const awayW = awayMatches.filter(m => m.goals_for > m.goals_against).length;
                    const awayD = awayMatches.filter(m => m.goals_for === m.goals_against).length;
                    const awayL = awayMatches.filter(m => m.goals_for < m.goals_against).length;
                    const homeAvgGF = homeMatches.length > 0 ? +(homeMatches.reduce((a, m) => a + m.goals_for, 0) / homeMatches.length).toFixed(1) : 0;
                    const homeAvgGA = homeMatches.length > 0 ? +(homeMatches.reduce((a, m) => a + m.goals_against, 0) / homeMatches.length).toFixed(1) : 0;
                    const awayAvgGF = awayMatches.length > 0 ? +(awayMatches.reduce((a, m) => a + m.goals_for, 0) / awayMatches.length).toFixed(1) : 0;
                    const awayAvgGA = awayMatches.length > 0 ? +(awayMatches.reduce((a, m) => a + m.goals_against, 0) / awayMatches.length).toFixed(1) : 0;

                    // By competition
                    const compMap: Record<string, { w: number; d: number; l: number; gf: number; ga: number; count: number }> = {};
                    matches.forEach(m => {
                      const c = m.competition || 'Unknown';
                      if (!compMap[c]) compMap[c] = { w: 0, d: 0, l: 0, gf: 0, ga: 0, count: 0 };
                      compMap[c].count++;
                      compMap[c].gf += m.goals_for;
                      compMap[c].ga += m.goals_against;
                      if (m.goals_for > m.goals_against) compMap[c].w++;
                      else if (m.goals_for === m.goals_against) compMap[c].d++;
                      else compMap[c].l++;
                    });

                    // Formations faced
                    const formationMap: Record<string, { w: number; d: number; l: number; count: number }> = {};
                    matches.forEach(m => {
                      const f = m.opponent_formation;
                      if (!f) return;
                      if (!formationMap[f]) formationMap[f] = { w: 0, d: 0, l: 0, count: 0 };
                      formationMap[f].count++;
                      if (m.goals_for > m.goals_against) formationMap[f].w++;
                      else if (m.goals_for === m.goals_against) formationMap[f].d++;
                      else formationMap[f].l++;
                    });
                    const formations = Object.entries(formationMap).filter(([_, v]) => v.count >= 2).sort((a, b) => {
                      const aWr = a[1].w / a[1].count;
                      const bWr = b[1].w / b[1].count;
                      return bWr - aWr;
                    });

                    return (
                      <>
                        {/* Playing Style Card */}
                        <div className="bg-[#12121c] border border-gray-800 rounded-xl p-4">
                          <p className="text-[10px] text-gray-500 uppercase font-semibold tracking-wider mb-2">Playing Style</p>
                          <div className="flex items-center gap-3">
                            <div className="text-2xl font-black" style={{ color: styleColor }}>{playingStyle}</div>
                            <div className="text-xs text-gray-400">{avgPossession}% avg possession</div>
                          </div>
                          <div className="mt-2 w-full bg-gray-800 rounded-full h-2 overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${avgPossession}%`, backgroundColor: styleColor }} />
                          </div>
                        </div>

                        {/* Home vs Away */}
                        {(homeMatches.length > 0 || awayMatches.length > 0) && (
                          <div className="grid grid-cols-2 gap-3">
                            <div className="bg-[#12121c] border border-gray-800 rounded-xl p-4">
                              <div className="flex items-center gap-2 mb-2">
                                <Home className="w-4 h-4 text-emerald-400" />
                                <p className="text-xs font-semibold text-emerald-400 uppercase">Home</p>
                              </div>
                              <p className="text-sm font-bold text-white">{homeW}W {homeD}D {homeL}L</p>
                              <p className="text-[10px] text-gray-500 mt-1">Avg {homeAvgGF} GF / {homeAvgGA} GA</p>
                              <p className="text-[10px] text-gray-500">{homeMatches.length} matches</p>
                            </div>
                            <div className="bg-[#12121c] border border-gray-800 rounded-xl p-4">
                              <div className="flex items-center gap-2 mb-2">
                                <Plane className="w-4 h-4 text-blue-400" />
                                <p className="text-xs font-semibold text-blue-400 uppercase">Away</p>
                              </div>
                              <p className="text-sm font-bold text-white">{awayW}W {awayD}D {awayL}L</p>
                              <p className="text-[10px] text-gray-500 mt-1">Avg {awayAvgGF} GF / {awayAvgGA} GA</p>
                              <p className="text-[10px] text-gray-500">{awayMatches.length} matches</p>
                            </div>
                          </div>
                        )}

                        {/* By Competition */}
                        {Object.keys(compMap).length > 0 && (
                          <div className="bg-[#12121c] border border-gray-800 rounded-xl p-4">
                            <p className="text-[10px] text-gray-500 uppercase font-semibold tracking-wider mb-3">By Competition</p>
                            <div className="space-y-2">
                              {Object.entries(compMap).sort((a, b) => b[1].count - a[1].count).map(([comp, stats]) => (
                                <div key={comp} className="flex items-center justify-between py-1.5 border-b border-gray-800 last:border-0">
                                  <span className="text-xs text-white font-medium truncate flex-1 min-w-0 mr-2">{comp}</span>
                                  <div className="flex items-center gap-3 flex-shrink-0">
                                    <span className="text-[10px] font-bold">
                                      <span className="text-emerald-400">{stats.w}W</span>{' '}
                                      <span className="text-gray-400">{stats.d}D</span>{' '}
                                      <span className="text-rose-400">{stats.l}L</span>
                                    </span>
                                    <span className="text-[10px] text-gray-500">{stats.gf}GF/{stats.ga}GA</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Formations Faced */}
                        {formations.length > 0 && (
                          <div className="bg-[#12121c] border border-gray-800 rounded-xl p-4">
                            <p className="text-[10px] text-gray-500 uppercase font-semibold tracking-wider mb-3">Formations Faced (min 2 matches)</p>
                            <div className="space-y-2">
                              {formations.map(([formation, stats]) => {
                                const winRate = Math.round((stats.w / stats.count) * 100);
                                return (
                                  <div key={formation} className="flex items-center justify-between py-1.5 border-b border-gray-800 last:border-0">
                                    <span className="text-xs text-white font-medium">{formation}</span>
                                    <div className="flex items-center gap-3">
                                      <span className="text-[10px] font-bold">
                                        <span className="text-emerald-400">{stats.w}W</span>{' '}
                                        <span className="text-gray-400">{stats.d}D</span>{' '}
                                        <span className="text-rose-400">{stats.l}L</span>
                                      </span>
                                      <span className={cn('text-[10px] font-bold px-1.5 py-0.5 rounded', winRate >= 60 ? 'bg-emerald-500/20 text-emerald-400' : winRate >= 40 ? 'bg-amber-500/20 text-amber-400' : 'bg-rose-500/20 text-rose-400')}>
                                        {winRate}% WR
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ============================================================ */}
        {/* FEATURE: Player Comparison Modal */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showPlayerCompare && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowPlayerCompare(false)}>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-2xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="p-4 sm:p-6 border-b border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-rose-500/20">
                      <Swords className="w-5 h-5 text-rose-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-white">Compare Players</h2>
                      <p className="text-xs text-gray-500">Head-to-head stat comparison</p>
                    </div>
                  </div>
                  <button onClick={() => setShowPlayerCompare(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                </div>
                <div className="p-4 sm:p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                  {/* Player selectors */}
                  <div className="grid grid-cols-2 gap-3">
                    <select
                      value={comparePlayer1}
                      onChange={e => setComparePlayer1(e.target.value)}
                      className="bg-[#12121c] border border-gray-800 rounded-lg text-white text-sm p-2 focus:outline-none focus:border-gray-600"
                    >
                      <option value="">Select Player 1</option>
                      {[...playerStats].sort((a, b) => a.name.localeCompare(b.name)).map(p => (
                        <option key={p.id} value={p.name}>{p.name}</option>
                      ))}
                    </select>
                    <select
                      value={comparePlayer2}
                      onChange={e => setComparePlayer2(e.target.value)}
                      className="bg-[#12121c] border border-gray-800 rounded-lg text-white text-sm p-2 focus:outline-none focus:border-gray-600"
                    >
                      <option value="">Select Player 2</option>
                      {[...playerStats].sort((a, b) => a.name.localeCompare(b.name)).map(p => (
                        <option key={p.id} value={p.name}>{p.name}</option>
                      ))}
                    </select>
                  </div>

                  {comparePlayer1 && comparePlayer2 && comparePlayer1 !== comparePlayer2 && (() => {
                    const p1 = playerStats.find(p => p.name === comparePlayer1);
                    const p2 = playerStats.find(p => p.name === comparePlayer2);
                    if (!p1 || !p2) return null;

                    const stats = [
                      { label: 'Goals', v1: p1.goals, v2: p2.goals },
                      { label: 'Assists', v1: p1.assists, v2: p2.assists },
                      { label: 'Appearances', v1: p1.matches_played, v2: p2.matches_played },
                      { label: 'Avg Rating', v1: +(p1.avg_rating || 0).toFixed(2), v2: +(p2.avg_rating || 0).toFixed(2) },
                      { label: 'Goals/Match', v1: p1.matches_played > 0 ? +(p1.goals / p1.matches_played).toFixed(2) : 0, v2: p2.matches_played > 0 ? +(p2.goals / p2.matches_played).toFixed(2) : 0 },
                      { label: 'Assists/Match', v1: p1.matches_played > 0 ? +(p1.assists / p1.matches_played).toFixed(2) : 0, v2: p2.matches_played > 0 ? +(p2.assists / p2.matches_played).toFixed(2) : 0 },
                    ];

                    return (
                      <div className="space-y-3">
                        {/* Player names header */}
                        <div className="flex items-center justify-between px-2">
                          <span className="text-sm font-bold" style={{ color: theme.primary }}>{p1.name}</span>
                          <span className="text-xs text-gray-500">vs</span>
                          <span className="text-sm font-bold text-rose-400">{p2.name}</span>
                        </div>
                        {stats.map(stat => {
                          const max = Math.max(stat.v1, stat.v2, 0.01);
                          const p1Width = (stat.v1 / max) * 100;
                          const p2Width = (stat.v2 / max) * 100;
                          return (
                            <div key={stat.label} className="bg-[#12121c] border border-gray-800 rounded-lg p-3">
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-bold" style={{ color: theme.primary }}>{stat.v1}</span>
                                <span className="text-[10px] text-gray-500 uppercase font-semibold">{stat.label}</span>
                                <span className="text-xs font-bold text-rose-400">{stat.v2}</span>
                              </div>
                              <div className="flex items-center gap-1 h-3">
                                <div className="flex-1 flex justify-end">
                                  <div className="h-full rounded-l" style={{ width: `${p1Width}%`, backgroundColor: theme.primary, minWidth: stat.v1 > 0 ? '4px' : '0' }} />
                                </div>
                                <div className="w-px h-full bg-gray-700 flex-shrink-0" />
                                <div className="flex-1">
                                  <div className="h-full rounded-r" style={{ width: `${p2Width}%`, backgroundColor: '#f43f5e', minWidth: stat.v2 > 0 ? '4px' : '0' }} />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}

                  {comparePlayer1 && comparePlayer2 && comparePlayer1 === comparePlayer2 && (
                    <p className="text-sm text-gray-500 text-center py-4">Please select two different players</p>
                  )}

                  {(!comparePlayer1 || !comparePlayer2) && (
                    <p className="text-sm text-gray-500 text-center py-8">Select two players to compare</p>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ============================================================ */}
        {/* FEATURE: Season Race Modal */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showSeasonRace && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onClick={() => setShowSeasonRace(false)}>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="bg-[#0a0a15] border border-gray-800 rounded-2xl w-full max-w-3xl my-4 sm:my-8 overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="p-4 sm:p-6 border-b border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-cyan-500/20">
                      <BarChart3 className="w-5 h-5 text-cyan-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-white">Season Race</h2>
                      <p className="text-xs text-gray-500">Cumulative form comparison across seasons (W=+1, D=0, L=-1)</p>
                    </div>
                  </div>
                  <button onClick={() => setShowSeasonRace(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                </div>
                <div className="p-4 sm:p-6 max-h-[70vh] overflow-y-auto">
                  {loadingSeasonRace ? (
                    <div className="text-center py-12"><RefreshCw className="w-6 h-6 text-gray-500 animate-spin mx-auto" /><p className="text-sm text-gray-500 mt-2">Loading season data...</p></div>
                  ) : seasonRaceData.length > 0 ? (
                    (() => {
                      const raceColors = ['#10b981', '#f59e0b', '#3b82f6', '#8b5cf6', '#ef4444', '#14b8a6', '#ec4899', '#6366f1'];
                      // Build unified data: matchday as X axis, each season as a line
                      const maxMatchday = Math.max(...seasonRaceData.map((s: any) => s.points.length));
                      const chartData: any[] = [];
                      for (let i = 0; i < maxMatchday; i++) {
                        const point: any = { matchday: i + 1 };
                        seasonRaceData.forEach((s: any) => {
                          if (i < s.points.length) {
                            point[s.seasonName] = s.points[i].form;
                          }
                        });
                        chartData.push(point);
                      }

                      return (
                        <div>
                          <div className="h-[350px] sm:h-[400px]">
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart data={chartData}>
                                <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} />
                                <XAxis dataKey="matchday" label={{ value: 'Matchday', position: 'insideBottom', offset: -5, fill: chartAxisFill, fontSize: 11 }} tick={{ fill: chartAxisFill, fontSize: 10 }} />
                                <YAxis tick={{ fill: chartAxisFill, fontSize: 10 }} label={{ value: 'Cumulative Form', angle: -90, position: 'insideLeft', fill: chartAxisFill, fontSize: 11 }} />
                                <RechartsTooltip contentStyle={chartTooltipStyle} />
                                <ReferenceLine y={0} stroke="#374151" strokeDasharray="3 3" />
                                {seasonRaceData.map((s: any, idx: number) => (
                                  <Line
                                    key={s.seasonId}
                                    type="monotone"
                                    dataKey={s.seasonName}
                                    stroke={s.seasonId === selectedSeason?.id ? theme.primary : raceColors[idx % raceColors.length]}
                                    strokeWidth={s.seasonId === selectedSeason?.id ? 3 : 1.5}
                                    dot={false}
                                    strokeDasharray={s.seasonId === selectedSeason?.id ? undefined : '5 5'}
                                  />
                                ))}
                              </LineChart>
                            </ResponsiveContainer>
                          </div>
                          {/* Legend */}
                          <div className="flex flex-wrap gap-3 mt-4 justify-center">
                            {seasonRaceData.map((s: any, idx: number) => (
                              <div key={s.seasonId} className="flex items-center gap-1.5">
                                <div className="w-3 h-1 rounded-full" style={{ backgroundColor: s.seasonId === selectedSeason?.id ? theme.primary : raceColors[idx % raceColors.length] }} />
                                <span className={cn('text-[10px]', s.seasonId === selectedSeason?.id ? 'text-white font-bold' : 'text-gray-500')}>{s.seasonName} ({s.points.length} matches)</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <p className="text-sm text-gray-500 text-center py-8">No season data available</p>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

      {/* Floating scroll arrow */}
      <button
        onClick={() => {
          if (isNearBottom) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else {
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
          }
        }}
        className="fixed bottom-4 right-4 z-50 p-3 rounded-full shadow-lg shadow-black/40 border border-white/10 text-white transition-all duration-200 hover:scale-110 active:scale-95"
        style={{ backgroundColor: theme.primary }}
      >
        {isNearBottom ? <ArrowUp className="w-5 h-5" /> : <ArrowDown className="w-5 h-5" />}
      </button>
    </div>
  );
}

function StatCard({ title, value, icon, subtitle, trend, onClick }: { title: string, value: string | number, icon: React.ReactNode, subtitle?: string, trend?: string, onClick?: () => void }) {
  return (
    <div
      className={`bg-[#12121c] rounded-xl border border-gray-800 hover:border-gray-700 transition-colors shadow-lg shadow-black/20 p-5 ${onClick ? 'cursor-pointer' : ''}`}
      onClick={onClick}
    >
      <div className="flex justify-between items-start mb-4">
        <p className="text-sm font-medium text-gray-400">{title}</p>
        <div className="p-2 bg-gray-800/50 rounded-lg">
          {icon}
        </div>
      </div>
      <div className="flex items-baseline gap-2">
        <h3 className="text-2xl font-bold text-white">{value}</h3>
      </div>
      {subtitle && <p className="text-xs text-gray-500 mt-1">{subtitle}</p>}
    </div>
  );
}

function StreakItem({ label, value, suffix, icon, onClick }: { label: string, value: number, suffix: string, icon: React.ReactNode, onClick?: () => void }) {
  return (
    <div className={`p-4 flex items-center justify-between hover:bg-gray-800/40 transition-colors ${onClick ? 'cursor-pointer' : ''}`} onClick={onClick}>
      <div className="flex items-center gap-3">
        <div className="p-2 bg-gray-800/50 rounded-lg">
          {icon}
        </div>
        <p className="text-sm font-medium text-white">{label}</p>
      </div>
      <div className="flex items-center gap-2">
        <p className="font-bold text-white">
          {value} <span className="text-xs font-normal text-gray-500">{suffix}</span>
        </p>
        {onClick && <ChevronDown className="w-3.5 h-3.5 text-gray-600" />}
      </div>
    </div>
  );
}
