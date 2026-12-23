import React, { useMemo, useState } from 'react';
import { Clock, Heart, Search, Smile, ThumbsUp, Wrench } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export interface EmojiEntry {
  char: string;
  keywords: string;
}

type CategoryKey = 'recent' | 'smileys' | 'gestures' | 'hearts' | 'work';

const RECENT_STORAGE_KEY = 'geodecor_chat_recent_emojis_v1';
const DEFAULT_RECENT = ['👍', '❤️', '😂', '😊', '🙏', '👌', '🔥', '✅', '🎉', '😍', '🤝', '👏'];

const CATEGORIES: Array<{
  key: CategoryKey;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { key: 'recent', label: 'ხშირი', icon: Clock },
  { key: 'smileys', label: 'სახეები', icon: Smile },
  { key: 'gestures', label: 'ჟესტები', icon: ThumbsUp },
  { key: 'hearts', label: 'გულები', icon: Heart },
  { key: 'work', label: 'სამუშაო', icon: Wrench },
];

// Classic Unicode emojis with broad cross-platform support (including Windows 7 / Chrome 109)
const EMOJI_DATA: Record<Exclude<CategoryKey, 'recent'>, EmojiEntry[]> = {
  smileys: [
    { char: '😀', keywords: 'ღიმილი სიცილი grin smile happy ბედნიერი' },
    { char: '😃', keywords: 'ღიმილი happy smile კარგი' },
    { char: '😄', keywords: 'სიცილი ღიმილი smile laugh' },
    { char: '😁', keywords: 'კბილები ღიმილი grin beam' },
    { char: '😆', keywords: 'სიცილი haha lol xd' },
    { char: '😅', keywords: 'ოფლი სიცილი sweat awkward' },
    { char: '🤣', keywords: 'სიცილი rofl lol haha ხარხარი' },
    { char: '😂', keywords: 'სიცილი ცრემლები lol haha cry laugh' },
    { char: '🙂', keywords: 'ღიმილი slight smile' },
    { char: '😊', keywords: 'მორცხვი ღიმილი blush warm თბილი' },
    { char: '😇', keywords: 'ანგელოზი angel innocent' },
    { char: '😍', keywords: 'სიყვარული გულები love heart eyes' },
    { char: '😘', keywords: 'კოცნა kiss love' },
    { char: '😗', keywords: 'კოცნა kiss' },
    { char: '😋', keywords: 'გემრიელი yum' },
    { char: '😜', keywords: 'თვალი ენა wink tongue' },
    { char: '🤪', keywords: 'გიჟური crazy silly' },
    { char: '😎', keywords: 'სათვალე cool sunglasses მაგარი' },
    { char: '🤓', keywords: 'სათვალე nerd ჭკვიანი' },
    { char: '🧐', keywords: 'დაკვირვება monocle inspect' },
    { char: '🤔', keywords: 'ფიქრი think hmm' },
    { char: '🤨', keywords: 'ეჭვი eyebrow' },
    { char: '😐', keywords: 'ნეიტრალური neutral' },
    { char: '😑', keywords: 'უემოციო expressionless' },
    { char: '🙄', keywords: 'თვალები eyeroll' },
    { char: '😏', keywords: 'ღიმილი smirk' },
    { char: '😒', keywords: 'უკმაყოფილო unamused' },
    { char: '😔', keywords: 'სევდიანი sad pensive' },
    { char: '😕', keywords: 'დაბნეული confused' },
    { char: '🙁', keywords: 'მოწყენილი frown' },
    { char: '😮', keywords: 'გაკვირვებული wow surprised' },
    { char: '😲', keywords: 'შოკი astonished wow' },
    { char: '😳', keywords: 'შერცხვენილი flushed' },
    { char: '🥺', keywords: 'გთხოვ please puppy eyes' },
    { char: '😢', keywords: 'ტირილი cry sad' },
    { char: '😭', keywords: 'ტირილი sob cry' },
    { char: '😤', keywords: 'გაბრაზებული huff' },
    { char: '😠', keywords: 'ბრაზი angry mad' },
    { char: '😡', keywords: 'ძალიან გაბრაზებული rage' },
    { char: '🤯', keywords: 'შოკი mind blown' },
    { char: '😴', keywords: 'ძილი sleep tired' },
    { char: '😷', keywords: 'ნიღაბი mask sick' },
    { char: '🥳', keywords: 'ზეიმი party celebrate გილოცავ' },
    { char: '🤗', keywords: 'ჩახუტება hug' },
    { char: '🤫', keywords: 'ჩუმად shh quiet' },
    { char: '🤭', keywords: 'სიცილი oops' },
    { char: '🤩', keywords: 'ვარსკვლავი star eyes wow' },
    { char: '😇', keywords: 'კეთილი halo' },
  ],
  gestures: [
    { char: '👍', keywords: 'კარგი მოწონება like thumbs up ok დიახ' },
    { char: '👎', keywords: 'არა ცუდი dislike thumbs down' },
    { char: '👌', keywords: 'ოკ ok კარგი perfect' },
    { char: '✌️', keywords: 'გამარჯვება peace victory' },
    { char: '🤞', keywords: 'წარმატება luck fingers crossed' },
    { char: '🤟', keywords: 'სიყვარული love you' },
    { char: '🤙', keywords: 'დარეკვა call me' },
    { char: '👏', keywords: 'ტაში clap bravo ყოჩაღ' },
    { char: '🙌', keywords: 'ვაშა hooray praise' },
    { char: '🙏', keywords: 'მადლობა გთხოვ thanks please pray' },
    { char: '🤝', keywords: 'შეთანხმება handshake deal' },
    { char: '💪', keywords: 'ძალა strong muscle მაგარი' },
    { char: '👋', keywords: 'გამარჯობა ნახვამდის wave hi bye' },
    { char: '✋', keywords: 'სტოპ ხელი hand stop' },
    { char: '☝️', keywords: 'ყურადღება up point' },
    { char: '👆', keywords: 'ზემოთ point up' },
    { char: '👇', keywords: 'ქვემოთ point down' },
    { char: '👉', keywords: 'მარჯვნივ point right' },
    { char: '👈', keywords: 'მარცხნივ point left' },
    { char: '✊', keywords: 'მუშტი fist' },
    { char: '👊', keywords: 'მუშტი punch' },
    { char: '✍️', keywords: 'წერა write' },
    { char: '👀', keywords: 'თვალები eyes look ნახე' },
    { char: '💯', keywords: 'ასი 100 perfect სრული' },
  ],
  hearts: [
    { char: '❤️', keywords: 'გული სიყვარული red heart love' },
    { char: '🧡', keywords: 'ნარინჯისფერი გული orange heart' },
    { char: '💛', keywords: 'ყვითელი გული yellow heart' },
    { char: '💚', keywords: 'მწვანე გული green heart' },
    { char: '💙', keywords: 'ლურჯი გული blue heart' },
    { char: '💜', keywords: 'იასამნისფერი გული purple heart' },
    { char: '🖤', keywords: 'შავი გული black heart' },
    { char: '💕', keywords: 'გულები two hearts love' },
    { char: '💖', keywords: 'ბრჭყვიალა გული sparkle heart' },
    { char: '💗', keywords: 'გული growing heart' },
    { char: '💔', keywords: 'გატეხილი გული broken heart' },
    { char: '❣️', keywords: 'გული heart exclamation' },
    { char: '🔥', keywords: 'ცეცხლი fire hot მაგარი' },
    { char: '✨', keywords: 'ბზინვარება sparkles' },
    { char: '⭐', keywords: 'ვარსკვლავი star' },
    { char: '🌟', keywords: 'ვარსკვლავი glowing star' },
    { char: '🎉', keywords: 'ზეიმი party tada გილოცავ' },
    { char: '🎊', keywords: 'კონფეტი confetti' },
    { char: '🎈', keywords: 'ბუშტი balloon' },
    { char: '🏆', keywords: 'თასი trophy win' },
    { char: '☀️', keywords: 'მზე sun' },
    { char: '🌈', keywords: 'ცისარტყელა rainbow' },
    { char: '🌹', keywords: 'ვარდი rose flower' },
    { char: '☕', keywords: 'ყავა coffee' },
  ],
  work: [
    { char: '✅', keywords: 'შესრულდა მზადაა check done ok' },
    { char: '☑️', keywords: 'მონიშნული check' },
    { char: '❌', keywords: 'არა შეცდომა cross cancel' },
    { char: '⚠️', keywords: 'ყურადღება გაფრთხილება warning alert' },
    { char: '❗', keywords: 'მნიშვნელოვანი exclamation' },
    { char: '❓', keywords: 'კითხვა question' },
    { char: '📌', keywords: 'მიმაგრება pin' },
    { char: '📎', keywords: 'სამაგრი clip attach' },
    { char: '📋', keywords: 'სია შეკვეთა clipboard list' },
    { char: '📝', keywords: 'ჩანაწერი შენიშვნა note memo' },
    { char: '📦', keywords: 'შეკვეთა ყუთი package box order' },
    { char: '🚚', keywords: 'მიწოდება მანქანა delivery truck' },
    { char: '📞', keywords: 'ტელეფონი ზარი phone call' },
    { char: '📱', keywords: 'მობილური mobile phone' },
    { char: '💬', keywords: 'ჩატი შეტყობინება message chat' },
    { char: '💰', keywords: 'ფული თანხა money cash ლარი' },
    { char: '💳', keywords: 'ბარათი გადახდა card pay' },
    { char: '🧾', keywords: 'ინვოისი ქვითარი receipt invoice' },
    { char: '📅', keywords: 'კალენდარი თარიღი date calendar' },
    { char: '⏰', keywords: 'დრო საათი alarm time clock' },
    { char: '⏳', keywords: 'მოლოდინი hourglass wait' },
    { char: '🔧', keywords: 'ინსტრუმენტი ხელსაწყო wrench tool' },
    { char: '🔨', keywords: 'ჩაქუჩი hammer tool' },
    { char: '⚙️', keywords: 'პარამეტრები მექანიზმი gear settings cnc' },
    { char: '📏', keywords: 'ზომა სახაზავი ruler size' },
    { char: '📐', keywords: 'ზომა კუთხე triangle ruler' },
    { char: '🎯', keywords: 'მიზანი target' },
    { char: '🚀', keywords: 'სწრაფად rocket fast' },
    { char: '🔔', keywords: 'ზარი შეტყობინება bell notif' },
    { char: '🏠', keywords: 'სახლი home' },
    { char: '🏭', keywords: 'საწარმო ქარხანა factory' },
    { char: '🔒', keywords: 'დაცული lock' },
  ],
};

const ALL_ENTRIES: EmojiEntry[] = [
  ...EMOJI_DATA.smileys,
  ...EMOJI_DATA.gestures,
  ...EMOJI_DATA.hearts,
  ...EMOJI_DATA.work,
];

function loadRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return DEFAULT_RECENT;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((x): x is string => typeof x === 'string').slice(0, 24);
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_RECENT;
}

function saveRecentEmoji(emoji: string, current: string[]): string[] {
  const next = [emoji, ...current.filter((e) => e !== emoji)].slice(0, 24);
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

interface ChatEmojiPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (emoji: string) => void;
  disabled?: boolean;
}

export const ChatEmojiPicker: React.FC<ChatEmojiPickerProps> = ({
  open,
  onOpenChange,
  onSelect,
  disabled = false,
}) => {
  const [category, setCategory] = useState<CategoryKey>('smileys');
  const [search, setSearch] = useState('');
  const [recent, setRecent] = useState<string[]>(() => loadRecentEmojis());

  const visibleEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      const seen = new Set<string>();
      return ALL_ENTRIES.filter((entry) => {
        if (seen.has(entry.char)) return false;
        if (entry.keywords.toLowerCase().includes(q) || entry.char.includes(q)) {
          seen.add(entry.char);
          return true;
        }
        return false;
      }).map((e) => e.char);
    }
    if (category === 'recent') {
      return recent;
    }
    const seen = new Set<string>();
    return EMOJI_DATA[category]
      .filter((entry) => {
        if (seen.has(entry.char)) return false;
        seen.add(entry.char);
        return true;
      })
      .map((e) => e.char);
  }, [category, search, recent]);

  const handlePick = (emoji: string) => {
    setRecent((prev) => saveRecentEmoji(emoji, prev));
    onSelect(emoji);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setSearch('');
      }}
    >
      <PopoverTrigger
        render={
          <button
            type="button"
            disabled={disabled}
            title="სმაილები"
            aria-label="სმაილების გახსნა"
            className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 ${
              open
                ? 'surface-primary-soft'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted'
            }`}
          />
        }
      >
        <Smile className="w-5 h-5" />
      </PopoverTrigger>

      <PopoverContent
        side="top"
        align="end"
        sideOffset={10}
        className="w-[304px] p-0 gap-0 overflow-hidden bg-popover border border-border shadow-2xl rounded-2xl"
      >
        {/* Search */}
        <div className="p-2 border-b border-border bg-card">
          <div className="flex items-center gap-2 rounded-lg bg-muted px-2.5 h-8">
            <Search className="size-3.5 text-muted-foreground shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="სმაილის ძებნა (მაგ: გული, კარგი)..."
              className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-none"
            />
          </div>
        </div>

        {/* Category Tabs */}
        {!search.trim() && (
          <div className="flex items-center justify-between px-1.5 py-1 border-b border-border bg-muted">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const active = category === cat.key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setCategory(cat.key)}
                  title={cat.label}
                  aria-label={cat.label}
                  className={`flex-1 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                    active
                      ? 'nav-tab-active'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  }`}
                >
                  <Icon className="size-4" />
                </button>
              );
            })}
          </div>
        )}

        {/* Emoji Grid */}
        <div className="h-[212px] overflow-y-auto p-2 bg-popover">
          {visibleEmojis.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
              სმაილი ვერ მოიძებნა
            </div>
          ) : (
            <>
              <div className="px-1 pb-1.5 text-[11px] font-medium text-muted-foreground">
                {search.trim()
                  ? 'ძებნის შედეგები'
                  : CATEGORIES.find((c) => c.key === category)?.label}
              </div>
              <div className="grid grid-cols-8 gap-0.5">
                {visibleEmojis.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handlePick(emoji)}
                    className="h-8 w-8 rounded-lg flex items-center justify-center text-[20px] leading-none hover:bg-accent transition-transform hover:scale-115 active:scale-95 cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};
