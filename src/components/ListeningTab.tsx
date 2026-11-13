import React from 'react';
import { Headphones, Sparkles, BookOpen } from 'lucide-react';
import type { Deck, Flashcard } from '../types';

interface ListeningTabProps {
  decks: Deck[];
  cards: Flashcard[];
  dueCount: number;
}

export const ListeningTab: React.FC<ListeningTabProps> = ({
  decks,
  cards,
  dueCount,
}) => {
  return (
    <div className="space-y-5 pb-16 pt-1">
      <div className="px-1">
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">リスニング</h2>
        <p className="text-xs text-slate-500 mt-1">
          登録した単語からポッドキャスト風ラジオや長文音声を生成して聴き流せます
        </p>
      </div>

      {/* 準備中カード（今後のBYOK生成機能用プレースホルダー） */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-2xs space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
          <Headphones className="w-6 h-6" />
        </div>

        <div className="space-y-1.5">
          <div className="inline-flex items-center space-x-1.5 text-[11px] font-bold text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full">
            <Sparkles className="w-3 h-3" />
            <span>AI教材生成（開発準備中）</span>
          </div>
          <h3 className="text-lg font-extrabold text-slate-900">
            あなたの単語帳から専用音声を生成
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            今日の復習対象（<strong className="text-slate-800">{dueCount}語</strong>）や各フォルダの単語をもとに、2人のパーソナリティによる会話解説ラジオや、文脈付き長文リスニングを自動生成する機能をここに実装予定です。
          </p>
        </div>

        <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 flex items-center justify-between text-xs">
          <div className="flex items-center space-x-2.5 text-slate-600">
            <BookOpen className="w-4 h-4 text-slate-400" />
            <span>現在の対象データ</span>
          </div>
          <span className="font-mono font-bold text-slate-800">
            {decks.length} フォルダ / {cards.length} 単語
          </span>
        </div>
      </div>
    </div>
  );
};
