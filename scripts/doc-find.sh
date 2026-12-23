#!/usr/bin/env bash
# doc-find.sh — read DOCUMENTATION.md without reading all of it.
#
#   scripts/doc-find.sh --toc                     # section index with line ranges + cost
#   scripts/doc-find.sh createBuffer              # find a symbol, show where it lives
#   scripts/doc-find.sh --section 3.2             # print just that subsection
#
# Plain grep and line ranges only: no model in the loop, so it never summarises the docs.
#
# Exit: 0 found, 1 nothing found, 2 usage/error.

set -uo pipefail

DOC="${DOC_FIND_PATH:-DOCUMENTATION.md}"
[ -f "$DOC" ] || { echo "doc-find: no $DOC (run from the repo root)" >&2; exit 2; }

MAX_MATCHES="${DOC_FIND_MAX:-8}"
FRAG="${DOC_FIND_FRAG:-110}"   # chars either side of a match
TOTAL=$(wc -l < "$DOC")

die() { printf 'doc-find: %s\n' "$*" >&2; exit 2; }
usage() { sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; }

# real token count for a line range (~4 chars per token), not a per-line guess
tokens_for() {
  awk -v s="$1" -v e="$2" 'NR>=s && NR<=e { c += length($0) + 1 } END { printf "%d", c / 4 }' "$DOC"
}

# all headings as: line<TAB>level<TAB>title
headings() { awk '/^## /{print NR"\t2\t"$0} /^### /{print NR"\t3\t"$0}' "$DOC"; }
H=$(headings)

# enclosing heading for a line: "title<TAB>start"
enclosing() {
  printf '%s\n' "$H" | awk -F'\t' -v t="$1" '
    $1 <= t { title=$3; start=$1 }
    $1 >  t { print title"\t"start; exit }
    END { if (title != "") print title"\t"start }
  '
}

# "start<TAB>end" for a heading title; ends at the next heading of equal or higher level
range_of() {
  printf '%s\n' "$H" | awk -F'\t' -v w="$1" -v total="$TOTAL" '
    $3 == w && !found { start=$1; lvl=$2; found=1; next }
    found && $2 <= lvl { print start"\t"($1-1); done=1; exit }
    END { if (found && !done) print start"\t"total }
  '
}

# a short window around the first occurrence of $2 in line $1
fragment() {
  sed -n "$1p" "$DOC" | awk -v t="$2" -v f="$FRAG" '
    {
      p = index(tolower($0), tolower(t))
      if (p == 0) { print substr($0,1,f*2); next }
      s = p - f; if (s < 1) s = 1
      e = p + length(t) + f; if (e > length($0)) e = length($0)
      frag = substr($0, s, e-s+1)
      if (s > 1) frag = "…" frag
      if (e < length($0)) frag = frag "…"
      print frag
    }'
}

# resolve "11.6" (exact section number) or a title fragment to a full heading title
resolve() {
  local arg="$1"
  if printf '%s' "$arg" | grep -qE '^[0-9]+(\.[0-9]+)?$'; then
    # exact number match only: "1.5" must not match "11.5"
    printf '%s\n' "$H" | awk -F'\t' -v a="$arg" '
      { t=$3; sub(/^#+ /, "", t); split(t, f, " "); sub(/\.$/, "", f[1]);
        if (f[1] == a) { print $3; exit } }'
  else
    printf '%s\n' "$H" | awk -F'\t' -v a="$arg" 'index($3, a) { print $3; exit }'
  fi
}

# "title | lines S-E | ~N tokens" for a heading title
describe() {
  local want="$1" r s e
  r=$(range_of "$want"); s=${r%%$'\t'*}; e=${r##*$'\t'}
  printf '%s\t%s\t%s\t%s' "$want" "$s" "$e" "$(tokens_for "$s" "$e")"
}

MODE=toc; ARG=""
case "${1:-}" in
  --toc|-t)      MODE=toc ;;
  --section|-s)  [ $# -ge 2 ] || die "--section needs a number like 3.2"; MODE=section; ARG="$2" ;;
  -h|--help)     usage; exit 0 ;;
  "")            usage; exit 2 ;;
  *)             MODE=search; ARG="$1" ;;
esac

# ---------------------------------------------------------------- toc
if [ "$MODE" = toc ]; then
  printf '%s\n' "$H" | awk -F'\t' -v total="$TOTAL" '
    { line[NR]=$1; lvl[NR]=$2; title[NR]=$3; n=NR }
    END {
      for (i=1; i<=n; i++) {
        end = total
        for (j=i+1; j<=n; j++) if (lvl[j] <= lvl[i]) { end = line[j]-1; break }
        print line[i]"\t"end"\t"((lvl[i]==3)?"    ":"") title[i]
      }
    }' > /tmp/doc-find.$$.toc

  while IFS=$'\t' read -r s e t; do
    printf '%-56s lines %5d-%5d  ~%6d tok\n' "$t" "$s" "$e" "$(tokens_for "$s" "$e")"
  done < /tmp/doc-find.$$.toc
  rm -f /tmp/doc-find.$$.toc
  exit 0
fi

# ---------------------------------------------------------------- section
if [ "$MODE" = section ]; then
  WANT=$(resolve "$ARG")
  [ -n "$WANT" ] || die "no section matching '$ARG' (try --toc)"
  IFS=$'\t' read -r _ S E N <<<"$(describe "$WANT")"
  printf '<!-- %s | lines %s-%s | ~%s tokens -->\n' "$WANT" "$S" "$E" "$N" >&2
  sed -n "${S},${E}p" "$DOC"
  exit 0
fi

# ---------------------------------------------------------------- search
if [ "$MODE" = search ]; then
  LINES=$(grep -inF -- "$ARG" "$DOC" | cut -d: -f1 | head -"$MAX_MATCHES")
  if [ -z "$LINES" ]; then
    printf 'doc-find: no match for "%s"\n' "$ARG" >&2
    printf 'try: scripts/doc-find.sh --toc\n' >&2
    exit 1
  fi

  # group matches by enclosing heading, in document order
  for ln in $LINES; do
    enc=$(enclosing "$ln")
    printf '%s\t%s\n' "${enc##*$'\t'}" "$ln"
  done | sort -n > /tmp/doc-find.$$.hits

  LAST=""
  while IFS=$'\t' read -r start ln; do
    if [ "$start" != "$LAST" ]; then
      [ -n "$LAST" ] && echo
      WANT=$(printf '%s\n' "$H" | awk -F'\t' -v s="$start" '$1 == s { print $3; exit }')
      IFS=$'\t' read -r _ S E N <<<"$(describe "$WANT")"
      printf '%s   (lines %s-%s, ~%s tok)\n' "$WANT" "$S" "$E" "$N"
      LAST="$start"
    fi
    printf '  L%s: %s\n' "$ln" "$(fragment "$ln" "$ARG")"
  done < /tmp/doc-find.$$.hits
  rm -f /tmp/doc-find.$$.hits

  echo
  echo "read a whole section with: scripts/doc-find.sh --section <number>"
  exit 0
fi
