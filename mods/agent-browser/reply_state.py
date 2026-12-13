"""Recognize a direct request in the closing prose of a public assistant reply."""
import re
from public_text import display


_OPTION = re.compile(r"^(?:[-*+]\s|\d+[.)]\s|[A-D][.)]\s)")
_KO_QUESTION = re.compile(r"(?:까요|나요|가요|예요|이에요|세요|습니까|을까|할까|릴까)\s*[?？]$")
_EN_QUESTION = re.compile(r"^(?:(?:can|could|would|will|do|did|are|have) you\b|"
                          r"(?:shall|should|may|can|could) (?:I|we)\b|which\b|"
                          r"(?:what|how|when|where) (?:would|should|do|can|did)\b).*[?？]$", re.I)
_KO_REQUEST = re.compile(r"(?:알려|말씀해|답해|답변해|선택해|회신해)\s*(?:줘|줘요|주세요|주십시오)[.!。]?$")
_EN_REQUEST = re.compile(r"^(?:please\s+)?(?:let me know (?:which|whether|your)|"
                         r"confirm (?:whether|which|that)|(?:pick|choose|select) (?:one|which|an option)|"
                         r"reply with|tell me (?:which|whether))\b", re.I)


def direct_request(line):
    tail = re.sub(r'`[^`]*`', '…', line).replace('**', '').replace('__', '').strip()
    sentence = re.split(r'(?<=[.!?。！？])\s+', tail)[-1].strip()
    if re.search(r'(?:필요|원)하(?:시)?면|필요하면|if you (?:need|want|like)\b', sentence, re.I):
        return False
    return bool(_KO_QUESTION.search(sentence) or _EN_QUESTION.search(sentence)
                or _KO_REQUEST.search(sentence) or _EN_REQUEST.search(sentence))


def _prose(text):
    if not isinstance(text, str):
        return []
    # A command, quotation or example can contain a question without asking the user.
    lines = []
    fence = None
    for raw in text.splitlines():
        line = raw.strip()
        marker = re.match(r'^(`{3,}|~{3,})', line)
        if marker:
            delimiter = marker.group()
            if fence is None:
                fence = delimiter
            elif delimiter.startswith(fence):
                fence = None
            continue
        if line and not fence and not line.startswith('>'):
            lines.append(line)
    return lines


def _question(lines):
    if not lines:
        return ""
    if direct_request(_OPTION.sub('', lines[-1])):
        return lines[-1]
    # A question can also introduce a trailing list of choices.
    index = len(lines)-1
    while index >= 0 and _OPTION.match(lines[index]):
        index -= 1
    if 0 <= index < len(lines)-1 and direct_request(lines[index]):
        return " ".join(lines[index:])
    return ""


def asks_for_reply(text):
    return bool(_question(_prose(text)))


def excerpt(text, question=False):
    lines = _prose(text)
    if question:
        request = _question(lines)
        if request:
            return display(request, 220)
    return display(" ".join(lines), 220)
