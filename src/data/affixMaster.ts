export interface AffixDefinition {
  id: string;
  type: 'prefix' | 'suffix';
  label: string;       // UIのハブに表示する見出し
  forms: string[];     // 代表的な異形態
  meaning: string;     // 統一された意味
  pos?: string;        // 接尾辞の場合の品詞（名詞・動詞・形容詞・副詞）
}

export const PREFIX_MASTER: AffixDefinition[] = [
  // 否定・逆・分離
  { id: 'pre_in_not', type: 'prefix', label: 'in- / im- (否定)', forms: ['in-', 'im-', 'il-', 'ir-'], meaning: '〜でない、無（否定）' },
  { id: 'pre_un', type: 'prefix', label: 'un-', forms: ['un-'], meaning: '〜でない、逆の動作' },
  { id: 'pre_dis', type: 'prefix', label: 'dis- / dif-', forms: ['dis-', 'dif-', 'di-'], meaning: '分離、否定、逆' },
  { id: 'pre_de', type: 'prefix', label: 'de-', forms: ['de-'], meaning: '下へ、離れて、打ち消し' },
  { id: 'pre_a_not', type: 'prefix', label: 'a- / an- (否定)', forms: ['a-', 'an-'], meaning: '無、非〜（ギリシャ語由来）' },
  { id: 'pre_anti', type: 'prefix', label: 'anti- / contra-', forms: ['anti-', 'ant-', 'contra-', 'counter-'], meaning: '反対、対抗' },
  { id: 'pre_non', type: 'prefix', label: 'non-', forms: ['non-'], meaning: '非〜、無〜' },

  // 方向・空間・位置
  { id: 'pre_in_into', type: 'prefix', label: 'in- / im- (中へ)', forms: ['in-', 'im-', 'en-', 'em-'], meaning: '中へ、上に、〜にする' },
  { id: 'pre_ex', type: 'prefix', label: 'ex- / e-', forms: ['ex-', 'e-', 'ef-'], meaning: '外へ、完全に' },
  { id: 'pre_pro', type: 'prefix', label: 'pro-', forms: ['pro-'], meaning: '前へ、賛成して、代理' },
  { id: 'pre_pre', type: 'prefix', label: 'pre- / ante-', forms: ['pre-', 'ante-'], meaning: '前に、あらかじめ' },
  { id: 'pre_post', type: 'prefix', label: 'post-', forms: ['post-'], meaning: '後に、〜以降' },
  { id: 'pre_re', type: 'prefix', label: 're-', forms: ['re-'], meaning: '後ろへ、再び、強意' },
  { id: 'pre_sub', type: 'prefix', label: 'sub-', forms: ['sub-', 'sup-', 'sus-', 'suc-'], meaning: '下に、副次的な' },
  { id: 'pre_super', type: 'prefix', label: 'super- / sur-', forms: ['super-', 'sur-'], meaning: '上に、超えて' },
  { id: 'pre_trans', type: 'prefix', label: 'trans-', forms: ['trans-', 'tra-'], meaning: '横切って、越えて、変化' },
  { id: 'pre_inter', type: 'prefix', label: 'inter-', forms: ['inter-'], meaning: '間に、相互に' },
  { id: 'pre_intra', type: 'prefix', label: 'intra- / intro-', forms: ['intra-', 'intro-'], meaning: '内側に、内部へ' },
  { id: 'pre_per', type: 'prefix', label: 'per-', forms: ['per-'], meaning: '通り抜けて、完全に' },
  { id: 'pre_circum', type: 'prefix', label: 'circum- / peri-', forms: ['circum-', 'peri-'], meaning: '周囲に、周りを' },
  { id: 'pre_ab', type: 'prefix', label: 'ab- / abs-', forms: ['ab-', 'abs-'], meaning: '離れて、そむいて' },
  { id: 'pre_ad', type: 'prefix', label: 'ad-', forms: ['ad-', 'ac-', 'af-', 'ag-', 'ap-', 'as-', 'at-'], meaning: '〜へ、方向、付加' },
  { id: 'pre_ob', type: 'prefix', label: 'ob-', forms: ['ob-', 'oc-', 'of-', 'op-'], meaning: '向かって、逆らって、覆って' },

  // 集合・程度・数・時間（CS・学術頻出）
  { id: 'pre_con', type: 'prefix', label: 'con- / com-', forms: ['con-', 'com-', 'col-', 'cor-', 'co-'], meaning: '一緒に、完全に' },
  { id: 'pre_syn', type: 'prefix', label: 'syn- / sym-', forms: ['syn-', 'sym-', 'sys-'], meaning: '共に、同時に（ギリシャ語由来）' },
  { id: 'pre_auto', type: 'prefix', label: 'auto-', forms: ['auto-'], meaning: '自己、自動' },
  { id: 'pre_mono', type: 'prefix', label: 'mono- / uni-', forms: ['mono-', 'uni-'], meaning: '1つの、単一の' },
  { id: 'pre_bi', type: 'prefix', label: 'bi- / di-', forms: ['bi-', 'di-', 'du-'], meaning: '2つの、二重の' },
  { id: 'pre_poly', type: 'prefix', label: 'poly- / multi-', forms: ['poly-', 'multi-'], meaning: '多くの、複数の' },
  { id: 'pre_iso', type: 'prefix', label: 'iso- / homo-', forms: ['iso-', 'homo-'], meaning: '等しい、同じ' },
  { id: 'pre_hetero', type: 'prefix', label: 'hetero-', forms: ['hetero-'], meaning: '異なる、異種の' },
  { id: 'pre_meta', type: 'prefix', label: 'meta-', forms: ['meta-'], meaning: '変化、超越、高次の' },
  { id: 'pre_hyper', type: 'prefix', label: 'hyper- / over-', forms: ['hyper-', 'over-'], meaning: '過度に、超えて' },
  { id: 'pre_hypo', type: 'prefix', label: 'hypo- / under-', forms: ['hypo-', 'under-'], meaning: '下に、不足して' },
  { id: 'pre_bene', type: 'prefix', label: 'bene- / eu-', forms: ['bene-', 'eu-'], meaning: '良い、うまく' },
  { id: 'pre_mal', type: 'prefix', label: 'mal- / dys-', forms: ['mal-', 'dys-'], meaning: '悪い、異常な' },
];

export const SUFFIX_MASTER: AffixDefinition[] = [
  // 名詞化
  { id: 'suf_tion', type: 'suffix', label: '-tion / -sion', forms: ['-tion', '-sion', '-ion'], meaning: 'こと、状態、行為', pos: '名詞' },
  { id: 'suf_ity', type: 'suffix', label: '-ity / -ty', forms: ['-ity', '-ty'], meaning: '性質、状態', pos: '名詞' },
  { id: 'suf_ment', type: 'suffix', label: '-ment', forms: ['-ment'], meaning: '結果、手段、状態', pos: '名詞' },
  { id: 'suf_ance', type: 'suffix', label: '-ance / -ence', forms: ['-ance', '-ence', '-ancy', '-ency'], meaning: '性質、状態、行為', pos: '名詞' },
  { id: 'suf_ism', type: 'suffix', label: '-ism', forms: ['-ism'], meaning: '主義、現象、状態', pos: '名詞' },
  { id: 'suf_ist', type: 'suffix', label: '-ist / -er / -or', forms: ['-ist', '-er', '-or', '-ant', '-ent'], meaning: '〜する人、〜する装置', pos: '名詞' },
  { id: 'suf_ness', type: 'suffix', label: '-ness', forms: ['-ness'], meaning: '性質、度合い', pos: '名詞' },
  { id: 'suf_ure', type: 'suffix', label: '-ure / -ture', forms: ['-ure', '-ture'], meaning: '行為、結果、機構', pos: '名詞' },
  { id: 'suf_ology', type: 'suffix', label: '-logy / -graphy', forms: ['-logy', '-ology', '-graphy'], meaning: '〜学、記述法', pos: '名詞' },

  // 動詞化
  { id: 'suf_ate', type: 'suffix', label: '-ate', forms: ['-ate'], meaning: '〜にする、〜させる', pos: '動詞' },
  { id: 'suf_ize', type: 'suffix', label: '-ize / -ise', forms: ['-ize', '-ise'], meaning: '〜化する、〜にする', pos: '動詞' },
  { id: 'suf_ify', type: 'suffix', label: '-ify / -fy', forms: ['-ify', '-fy'], meaning: '〜にする、〜化する', pos: '動詞' },
  { id: 'suf_en', type: 'suffix', label: '-en', forms: ['-en'], meaning: '〜にする、〜になる', pos: '動詞' },

  // 形容詞化
  { id: 'suf_able', type: 'suffix', label: '-able / -ible', forms: ['-able', '-ible'], meaning: '〜できる、〜に値する', pos: '形容詞' },
  { id: 'suf_ive', type: 'suffix', label: '-ive / -ative', forms: ['-ive', '-ative', '-itive'], meaning: '〜の性質を持つ、〜的な', pos: '形容詞' },
  { id: 'suf_ous', type: 'suffix', label: '-ous / -ious', forms: ['-ous', '-ious', '-eous'], meaning: '〜に満ちた、〜の性質の', pos: '形容詞' },
  { id: 'suf_al', type: 'suffix', label: '-al / -ial', forms: ['-al', '-ial', '-ual'], meaning: '〜に関する、〜の性質の', pos: '形容詞' },
  { id: 'suf_ic', type: 'suffix', label: '-ic / -ical', forms: ['-ic', '-ical'], meaning: '〜の、〜的な', pos: '形容詞' },
  { id: 'suf_ant_adj', type: 'suffix', label: '-ant / -ent (形容詞)', forms: ['-ant', '-ent'], meaning: '〜している、〜の性質の', pos: '形容詞' },
  { id: 'suf_ary', type: 'suffix', label: '-ary / -ory', forms: ['-ary', '-ory'], meaning: '〜に関する、〜の傾向がある', pos: '形容詞' },
  { id: 'suf_less', type: 'suffix', label: '-less', forms: ['-less'], meaning: '〜がない（欠如）', pos: '形容詞' },
  { id: 'suf_ful', type: 'suffix', label: '-ful', forms: ['-ful'], meaning: '〜に満ちた', pos: '形容詞' },

  // 副詞化
  { id: 'suf_ly', type: 'suffix', label: '-ly', forms: ['-ly'], meaning: '〜に、〜的に（様態）', pos: '副詞' },
];

export const AFFIX_MAP = new Map<string, AffixDefinition>(
  [...PREFIX_MASTER, ...SUFFIX_MASTER].map((item) => [item.id, item])
);
