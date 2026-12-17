#!/usr/bin/env python3
"""stubify.py <android-stubs dir> <set> <source label> <java source> [Class.member ...]

Writes a signature-only stand-in of one androidx Java source file into <android-stubs dir>/<set>/<package path>/, for the gate
(gate.sh). The source comes from the library's own repository (androidx/androidx, androidx/media); <source label>
names it in the header (for example "androidx/media 1.11.1").

What it keeps: the package, the public and protected classes, interfaces and enums (nested too), their public and
protected constructors, methods and fields, `throws` clauses, generics, and the annotations Kotlin reads (androidx
and JSpecify NonNull/Nullable, RequiresApi, Deprecated, …). Every body becomes `throw new RuntimeException("Stub!")`,
as in android.jar; a constant keeps its value when it is a literal; other fields get a default value. @Override is
dropped (a stand-in superclass may not declare the method).

What it drops, and lists on stderr: members whose signature names a type that is neither in the JDK, the Android
framework (android.*), the same file, nor an existing stand-in in <android-stubs dir> or the gate's other jars. A dropped
member is a gap (a call to it fails to compile, which the gate reports as a stand-in error), never a silent pass.
Extra arguments `Class.member` drop those members too (for example ones that clash with another stand-in), and
`Class+Type` adds an interface the class reaches only through a type that has no stand-in (Preview.Builder is an
ExtendableBuilder through camera's internal UseCaseConfig.Builder).

It understands the plain Java that androidx is written in; it stops on anything it cannot read rather than guess.
"""
import os
import re
import sys

JAVA_LANG = set("""Object String CharSequence Integer Long Short Byte Character Boolean Float Double Number Void Class
Enum Comparable Iterable Runnable Thread Throwable Exception RuntimeException Error IllegalArgumentException
IllegalStateException UnsupportedOperationException NullPointerException IndexOutOfBoundsException
InterruptedException CloneNotSupportedException SecurityException ClassCastException ArithmeticException
NumberFormatException StringBuilder StringBuffer AutoCloseable Cloneable Math System Deprecated Override
SuppressWarnings SafeVarargs FunctionalInterface Record ThreadLocal Process ClassLoader""".split())
KEEP_ANNOTATIONS = {"NonNull", "Nullable", "Deprecated", "SuppressWarnings", "SafeVarargs",
                    "FunctionalInterface", "MainThread", "UiThread", "WorkerThread", "AnyThread", "CallSuper",
                    "ColorInt", "DrawableRes", "LayoutRes", "OptIn", "RequiresOptIn"}
JSPECIFY = {"org.jspecify.annotations.NonNull": "androidx.annotation.NonNull",
            "org.jspecify.annotations.Nullable": "androidx.annotation.Nullable"}
STUB = '{ throw new RuntimeException("Stub!"); }'


def tokenize_strip(src):
    """Remove comments; keep strings and chars intact."""
    out, i, n = [], 0, len(src)
    while i < n:
        c = src[i]
        if src.startswith('"""', i):
            j = src.index('"""', i + 3) + 3
            out.append(src[i:j]); i = j
        elif c == '"' or c == "'":
            j = i + 1
            while src[j] != c:
                j += 2 if src[j] == "\\" else 1
            out.append(src[i:j + 1]); i = j + 1
        elif src.startswith("//", i):
            j = src.find("\n", i); i = n if j < 0 else j
        elif src.startswith("/*", i):
            i = src.index("*/", i + 2) + 2; out.append(" ")
        else:
            out.append(c); i += 1
    return "".join(out)


def match_brace(s, i):
    """s[i] == '{' (or '(' / '<'); return the index after the matching close, skipping strings."""
    pairs = {"{": "}", "(": ")", "<": ">"}
    o, c = s[i], pairs[s[i]]
    depth, j = 0, i
    while j < len(s):
        ch = s[j]
        if ch in "\"'":
            q = ch; j += 1
            while s[j] != q:
                j += 2 if s[j] == "\\" else 1
        elif ch == o:
            depth += 1
        elif ch == c:
            depth -= 1
            if depth == 0:
                return j + 1
        j += 1
    raise SystemExit("stubify: unbalanced " + o)


def split_members(body):
    """Split a class body into (header, block-or-None, terminator) chunks at depth 0."""
    chunks, i, start, n = [], 0, 0, len(body)
    while i < n:
        ch = body[i]
        if ch in "\"'":
            q = ch; i += 1
            while body[i] != q:
                i += 2 if body[i] == "\\" else 1
            i += 1
        elif ch == "(":
            i = match_brace(body, i)
        elif ch == "{":
            j = match_brace(body, i)
            head = body[start:i]
            # An array initializer belongs to a field (`= {…};`): keep scanning to the `;`.
            if re.search(r"=\s*$", head) or re.search(r"=\s*new\s+[\w.<>\[\]\s]+$", head):
                i = j; continue
            chunks.append((head.strip(), body[i + 1:j - 1], "}")); i = start = j
        elif ch == ";":
            chunks.append((body[start:i].strip(), None, ";")); i += 1; start = i
        else:
            i += 1
    rest = body[start:].strip()
    if rest:
        chunks.append((rest, None, ""))
    return chunks


ANNOT = re.compile(r"@([\w.]+)(\s*\((?:[^()]|\([^()]*\))*\))?")


def annotations_of(head):
    return [(m.group(1), m.group(0)) for m in ANNOT.finditer(head)]


def strip_annotations(text, keep):
    def repl(m):
        name = m.group(1).split(".")[-1]
        return m.group(0) if (name in keep and name != "Override") else ""
    return ANNOT.sub(repl, text)


class Ctx:
    def __init__(self, pkg, imports, known, file_types):
        self.pkg, self.imports, self.known, self.file_types = pkg, imports, known, file_types
        self.dropped = []
        self.inherited = set()

    def resolvable(self, name, tvars):
        if name in tvars or name in JAVA_LANG or name in self.file_types or name in self.inherited:
            return True
        fq = self.imports.get(name)
        if fq is None:
            fq = f"{self.pkg}.{name}"
            return fq in self.known
        if fq.startswith(("android.", "dalvik.")) and FRAMEWORK:
            return fq in FRAMEWORK or fq.rsplit(".", 1)[0] in FRAMEWORK
        if fq.startswith(("java.", "javax.", "android.", "kotlin.", "org.json.", "dalvik.")):
            return True
        return fq in self.known or fq.rsplit(".", 1)[0] in self.known  # nested via outer


def type_names(sig):
    sig = re.sub(r"\.\s+", ".", ANNOT.sub(" ", sig))  # Outer.@NonNull Inner
    sig = re.sub(r'"(?:[^"\\]|\\.)*"', " ", sig)
    names = set()
    for m in re.finditer(r"(?<![\w.])([A-Z][\w]*)((?:\.[A-Z]\w*)*)", sig):
        names.add(m.group(1))
    return names


def type_vars(head):
    head = ANNOT.sub(" ", head)
    m = re.match(r"\s*((?:public|protected|private|static|final|abstract|synchronized|native|default|strictfp)\s+)*<", head)
    tv = set()
    if m:
        i = head.index("<", m.start())
        inner = head[i + 1:match_brace(head, i) - 1]
        depth, cur = 0, ""
        for ch in inner + ",":
            if ch == "<": depth += 1
            if ch == ">": depth -= 1
            if ch == "," and depth == 0:
                tv.add(cur.strip().split()[0] if cur.strip() else ""); cur = ""
            else:
                cur += ch
    return {t for t in tv if t}


def default_value(typ):
    typ = typ.strip()
    if typ in ("int", "long", "short", "byte", "char", "float", "double"):
        return "0"
    if typ == "boolean":
        return "false"
    return "null"


LITERAL = re.compile(r'^(?:[-+~()\s]|0x[0-9a-fA-F_]+[lL]?|\d[\d_]*(?:\.\d+)?(?:[eE][-+]?\d+)?[lLfFdD]?|"(?:[^"\\]|\\.)*"|\'(?:[^\'\\]|\\.)*\'|true|false|[|&^<>*/%]|<<|>>>?)+$')


def visible(head, in_interface):
    mods = re.findall(r"\b(public|protected|private)\b", ANNOT.sub(" ", head))
    if in_interface:
        return "private" not in mods
    return "public" in mods or "protected" in mods


def emit_class(head, body, ctx, indent, tvars_outer):
    kind = re.search(r"\b(class|interface|enum|@interface)\b", ANNOT.sub(" ", head)).group(1)
    tv = set(tvars_outer)
    m = re.search(r"\b(?:class|interface|enum)\s+(\w+)\s*(<)?", head)
    if m and m.group(2):
        i = head.index("<", m.start())
        for part in re.split(r",(?![^<]*>)", head[i + 1:match_brace(head, i) - 1]):
            tv.add(part.strip().split()[0])
    # A superclass must resolve (stop otherwise); an interface that has no stand-in is left out of the list (logged):
    # code that never uses the class as that interface compiles the same.
    sup = re.split(r"\b(?:class|interface|enum)\s+\w+", head, maxsplit=1)[-1]
    sup = sup[match_brace(sup, sup.index("<")):] if sup.lstrip().startswith("<") else sup  # skip the type parameters
    ext = re.search(r"\bextends\s+(.*?)(?=\bimplements\b|$)", sup, flags=re.S)
    imp = re.search(r"\bimplements\s+(.*)$", sup, flags=re.S)
    is_iface = re.search(r"\binterface\s+\w+", ANNOT.sub(" ", head)) is not None
    def keep_types(lst, what):
        kept = []
        for t in re.split(r",(?![^<]*>)", lst):
            t = t.strip()
            if not t:
                continue
            missing = [n for n in type_names(t) if not ctx.resolvable(n, tv)]
            if missing and (what == "implements" or is_iface):
                ctx.dropped.append(f"{m.group(1) if m else '?'} supertype {t}")
                continue
            if missing:
                raise SystemExit(f"stubify: {head.split('{')[0].strip()}: superclass {t} has no stand-in; write it first")
            kept.append(t)
        return kept
    tail = ""
    extra = [a.split("+", 1)[1] for a in ADD if m and a.split("+", 1)[0] == m.group(1)]
    if extra:
        imp_list = (imp.group(1) + ", " if imp else "") + ", ".join(extra)
        imp = re.match(r"(.*)", imp_list, flags=re.S)
    if ext:
        k = keep_types(ext.group(1), "extends")
        if k:
            tail += " extends " + ", ".join(k)
    if imp:
        k = keep_types(imp.group(1), "implements")
        if k:
            tail += (" extends " if is_iface else " implements ") + ", ".join(k)
    head = head[:len(head) - len(sup)] + re.sub(r"\b(extends|implements)\b.*$", "", sup, flags=re.S).rstrip() + tail
    super_fq = None
    if ext and not is_iface:
        sn = re.match(r"\s*([\w.]+)", ext.group(1)).group(1)
        first = sn.split(".")[0]
        pkg_of_first = ctx.imports[first].rsplit(".", 1)[0] if first in ctx.imports else ctx.pkg
        super_fq = f"{pkg_of_first}.{sn.split('.')[-1]}"  # stand-ins key nested classes by package and simple name
    out = [indent + " ".join(strip_annotations(head, KEEP_ANNOTATIONS).split()) + " {"]
    in_iface = kind in ("interface", "@interface")
    chunks = split_members(body)
    if kind == "enum":
        consts = chunks[0][0] if chunks and chunks[0][2] == ";" else (chunks[0][0] if chunks else "")
        names = [re.match(r"\s*(?:@\w+(?:\([^)]*\))?\s*)*(\w+)", c).group(1)
                 for c in re.split(r",(?![^(]*\))", consts) if c.strip()]
        out.append(indent + "    " + ", ".join(names) + ";")
        chunks = chunks[1:] if chunks and chunks[0][2] == ";" else []
    cls_name = m.group(1) if m else ""
    # Constructors: a stand-in constructor keeps the source's explicit super(...)/this(...) call so the class still
    # type-checks against its superclass. Arguments that are the constructor's own parameters or literals stay;
    # any other expression becomes __stubAny() (never run: the body throws next). A this(...) call is kept only when
    # a visible constructor of that arity remains.
    ctors = []
    for h, blk, term in chunks:
        c = ANNOT.sub(" ", h)
        nm = re.search(r"(\w+)\s*\(", c)
        if blk is not None and nm and nm.group(1) == cls_name and not re.search(r"\b(class|interface|enum)\s", c):
            ctors.append((h, blk, visible(h, in_iface)))
    kept_arities = set()
    for h, blk, vis in ctors:
        if not [n for n in type_names(h) if not ctx.resolvable(n, tv | type_vars(h))]:
            kept_arities.add(len(params_of(h)))
    uses_any = [False]

    def ctor_body(h, blk, params):
        cm = re.match(r"\s*(super|this)\s*\(", blk)
        if not cm:
            return STUB
        i = blk.index("(", cm.start())
        args = split_args(blk[i + 1:match_brace(blk, i) - 1])
        new = []
        for a in args:
            a = " ".join(a.split())
            if a in params or a in ("null", "true", "false") or LITERAL.match(a) or re.fullmatch(r"android(\.\w+)+", a):
                new.append(a)
            elif '"' in a:
                new.append('""')  # a string expression (Exception(message + …) and the like)
            else:
                new.append("__stubAny()")
        if cm.group(1) == "this":
            # another constructor of this class: only an exact, unambiguous target (no replaced argument);
            # otherwise pass the parameters straight to the superclass (the View(Context, AttributeSet) pattern)
            if len(args) not in kept_arities or new != [" ".join(a.split()) for a in args]:
                if super_fq and (super_fq in CTORS_OF and len(params) in CTORS_OF[super_fq] or
                                 super_fq not in CTORS_OF and super_fq.startswith("android.")):
                    return "{ super(" + ", ".join(params) + '); throw new RuntimeException("Stub!"); }'
                return STUB
        elif super_fq and super_fq in CTORS_OF and len(new) not in CTORS_OF[super_fq]:
            # the superclass stand-in lost that constructor (a type with no stand-in): call one it kept
            n = min(CTORS_OF[super_fq])
            new = ["__stubAny()"] * n
        if cm.group(1) == "super" and new and new[0] == "__stubAny()" and re.search(r"\b(Exception|Error|Throwable)$", super_fq or ""):
            new[0] = "(String) __stubAny()"  # Throwable(String) and Throwable(Throwable) would both take an untyped null
        if "__stubAny()" in " ".join(new):
            uses_any[0] = True
        return "{ " + cm.group(1) + "(" + ", ".join(new) + ');' + ' throw new RuntimeException("Stub!"); }'

    emitted_ctor = False
    for h, blk, term in chunks:
        if not h or h.startswith("static") and blk is not None and re.fullmatch(r"static", h.strip()):
            continue
        if re.fullmatch(r"(static\s*)?", h) and blk is not None:
            continue  # initializer block
        clean = ANNOT.sub(" ", h)
        if re.search(r"@interface\s+\w", h):
            continue  # annotation types (IntDef typedefs and the like): Kotlin code does not name them
        if re.search(r"\b(class|interface|enum)\s+\w+", clean):
            if blk is None:
                continue
            if not visible(h, in_iface):
                continue
            nested = re.search(r"\b(?:class|interface|enum)\s+(\w+)", clean).group(1)
            if f"{cls_name}.{nested}" in DROP:
                ctx.dropped.append(f"{cls_name}.{nested} (asked)"); continue
            out += emit_class(h, blk, ctx, indent + "    ", tv if "static" not in clean else tvars_outer)
            continue
        name_m = re.search(r"(\w+)\s*\(", clean)
        is_ctor = blk is not None and name_m is not None and name_m.group(1) == cls_name
        if not visible(h, in_iface) and not is_ctor:
            continue  # constructors stay whatever their visibility: nested classes and subclasses call them
        is_method = name_m is not None and (term == "}" or "=" not in clean.split("(")[0])
        if is_method:
            mname = name_m.group(1)
            if f"{cls_name}.{mname}" in DROP:
                ctx.dropped.append(f"{cls_name}.{mname} (asked)"); continue
            if kind == "enum" and mname == cls_name:
                continue  # enum constructors are private
            mtv = tv | type_vars(h)
            missing = [n for n in type_names(h) if not ctx.resolvable(n, mtv)]
            if missing:
                ctx.dropped.append(f"{cls_name}.{mname}: {', '.join(sorted(missing))}"); continue
            sig = " ".join(strip_annotations(h, KEEP_ANNOTATIONS).split())
            abstract = re.search(r"\babstract\b", clean) or (in_iface and term == ";") or re.search(r"\bnative\b", clean)
            if re.search(r"\bnative\b", sig):
                sig = re.sub(r"\bnative\s+", "", sig); abstract = False
            if abstract and term == ";":
                out.append(indent + "    " + sig + ";")
            else:
                if in_iface and not re.search(r"\b(static|default|private)\b", clean):
                    sig = "default " + sig
                body_stub = STUB
                if mname == cls_name and blk is not None:
                    body_stub = ctor_body(h, blk, params_of(h))
                    emitted_ctor = True
                out.append(indent + "    " + sig + " " + body_stub)
        else:  # field(s)
            decl = h
            init = None
            if "=" in clean:
                decl, init = h.split("=", 1)
            dclean = ANNOT.sub(" ", decl)
            fm = re.match(r"\s*((?:(?:public|protected|private|static|final|transient|volatile)\s+)*)(.+?)\s+(\w+)\s*$", dclean)
            if not fm:
                raise SystemExit(f"stubify: cannot read field: {h}")
            mods, typ, fname = fm.groups()
            missing = [n for n in type_names(typ) if not ctx.resolvable(n, tv)]
            if missing:
                ctx.dropped.append(f"{cls_name}.{fname}: {', '.join(sorted(missing))}"); continue
            sig = " ".join(strip_annotations(decl, KEEP_ANNOTATIONS).split())
            final = "final" in mods.split() or in_iface
            if init is not None and LITERAL.match(init.strip()) and (final and ("static" in mods.split() or in_iface)):
                out.append(indent + f"    {sig} = {' '.join(init.split())};")
            elif final:
                out.append(indent + f"    {sig} = {default_value(typ)};")
            else:
                out.append(indent + f"    {sig};")
    if ctors and not emitted_ctor and kind == "class":
        # Every constructor named a type with no stand-in: give subclasses one to call (never used by Kotlin code).
        call = next((ctor_body(h, blk, []) for h, blk, _ in ctors if re.match(r"\s*super\s*\(", blk)), STUB)
        out.append(indent + f"    protected {cls_name}() {call}")
    if uses_any[0]:
        out.append(indent + "    private static <T> T __stubAny() { return null; }")
    out.append(indent + "}")
    return out


def split_args(text):
    args, depth, cur = [], 0, ""
    for ch in text:
        if ch in "(<[{":
            depth += 1
        elif ch in ")>]}":
            depth -= 1
        if ch == "," and depth == 0:
            args.append(cur); cur = ""
        else:
            cur += ch
    if cur.strip():
        args.append(cur)
    return args


def params_of(head):
    clean = ANNOT.sub(" ", head)
    i = clean.index("(")
    inner = clean[i + 1:match_brace(clean, i) - 1]
    return [a.split()[-1].strip() for a in split_args(inner) if a.strip()]


def known_types(stubs_dir):
    known = set()
    for root, _, files in os.walk(stubs_dir):
        for f in files:
            if f.endswith((".java", ".kt")):
                text = ANNOT.sub(" ", open(os.path.join(root, f), encoding="utf-8").read())
                pm = re.search(r"^\s*package\s+([\w.]+)", text, flags=re.M)
                if not pm:
                    continue
                for cm in re.finditer(r"^\s?(?:public |open |abstract |sealed |final |data |enum |fun |annotation |internal )*(?:class|interface|object|enum)\s+(\w+)", text, flags=re.M):
                    known.add(f"{pm.group(1)}.{cm.group(1)}")
                for cm in re.finditer(r"^\s\s+(?:public |protected |static |final |abstract |sealed |open |data |enum |fun |annotation )*(?:class|interface|object|enum)\s+(\w+)", text, flags=re.M):
                    known.add(f"{pm.group(1)}.{cm.group(1)}")  # nested: good enough for resolution by simple name
                    NESTED_OF.setdefault(f"{pm.group(1)}.{os.path.splitext(f)[0]}", set()).add(cm.group(1))
                if f.endswith(".java"):
                    names = set(re.findall(r"\b(?:class|enum)\s+(\w+)", text))
                    for c in re.finditer(r"^\s*(?:(?:public|protected|private)\s+)?(\w+)\s*(\([^)]*\))\s*\{", text, flags=re.M):
                        if c.group(1) in names:
                            CTORS_OF.setdefault(f"{pm.group(1)}.{c.group(1)}", set()).add(len(params_of("x" + c.group(2))))
    for extra in EXTRA_KNOWN:
        known.add(extra)
    return known


# Types from jars the gate puts on the classpath (Guava, kotlinx, …) that stand-ins may name.
EXTRA_KNOWN = {"com.google.common.util.concurrent.ListenableFuture", "com.google.common.collect.ImmutableList",
               "com.google.common.collect.ImmutableMap", "com.google.common.collect.ImmutableSet",
               "com.google.errorprone.annotations.CanIgnoreReturnValue", "com.google.errorprone.annotations.InlineMe",
               "com.google.common.base.Supplier", "com.google.common.base.Function"}
DROP = set()
ADD = set()
# Nested type names per stand-in file (top-level class FQN -> names): an inherited member type (SimpleBasePlayer.State
# used as `State` in CompositionPlayer) resolves through the supertypes the source file names.
NESTED_OF = {}
# Constructor arities per stand-in class (package.SimpleName -> {arity}), so a super(...) call can pick one that exists.
CTORS_OF = {}
# The classes in the Android framework jar (android-all), when ANDROID_ALL names it: an android.* import then has to
# exist there.
FRAMEWORK = set()


def load_framework():
    jar = os.environ.get("ANDROID_ALL")
    if not jar:
        return
    import zipfile
    with zipfile.ZipFile(jar) as z:
        for n in z.namelist():
            if n.endswith(".class"):
                FRAMEWORK.add(n[:-6].replace("/", ".").replace("$", "."))


def main():
    stubs_dir, set_name, label, src_path = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
    DROP.update(a for a in sys.argv[5:] if "+" not in a)
    ADD.update(a for a in sys.argv[5:] if "+" in a)
    load_framework()
    src = tokenize_strip(open(src_path, encoding="utf-8").read())
    pkg = re.search(r"^\s*package\s+([\w.]+)\s*;", src, flags=re.M).group(1)
    imports = {}
    import_lines = []
    for im in re.finditer(r"^\s*import\s+(static\s+)?([\w.]+)\s*;", src, flags=re.M):
        if im.group(1):
            continue
        fq = JSPECIFY.get(im.group(2), im.group(2))
        imports[fq.split(".")[-1]] = fq
    known = known_types(stubs_dir)
    body_start = re.search(r"^\s*((?:@[\w.]+(?:\([^)]*\))?\s*)*(?:public\s+)?(?:final\s+|abstract\s+)*(?:class|interface|enum|@interface)\s+\w+[^{]*)\{", src, flags=re.M)
    head = body_start.group(1)
    body = src[body_start.end() - 1:]
    body = body[1:match_brace(body, 0) - 1]
    # Types this file will define: the top-level one and its public or protected nested types.
    file_types = set(re.findall(r"\b(?:public|protected)\s+(?:(?:static|final|abstract|sealed)\s+)*(?:class|interface|enum)\s+(\w+)",
                                ANNOT.sub(" ", src))) - {d.split(".")[-1] for d in DROP}
    file_types |= set(re.findall(r"^(?:\s*@[\w.]+(?:\([^)]*\))?)*\s*(?:public\s+)?(?:(?:final|abstract)\s+)*(?:class|interface|enum)\s+(\w+)", src, flags=re.M)[:1])
    ctx = Ctx(pkg, imports, known, file_types)
    for sup in re.findall(r"\b(?:extends|implements)\s+([\w.<>,\s?]+?)\s*\{", ANNOT.sub(" ", src)):
        for n in re.findall(r"\b([A-Z]\w*)", sup):
            fq = imports.get(n, f"{pkg}.{n}")
            ctx.inherited |= NESTED_OF.get(fq, set())
    lines = emit_class(head, body, ctx, "", set())
    for name, fq in sorted(imports.items()):
        if ctx.resolvable(name, set()) and fq.rsplit(".", 1)[0] != pkg:
            import_lines.append(f"import {fq};")
    text = (f"// Stand-in generated by tools/jvmcheck/stubify.py from {label}: {os.path.basename(src_path)}.\n"
            f"// Signatures only; every body throws. Regenerate rather than edit by hand.\n"
            f"package {pkg};\n\n" + "\n".join(import_lines) + "\n\n" + "\n".join(lines) + "\n")
    cls = re.search(r"\b(?:class|interface|enum)\s+(\w+)", ANNOT.sub(" ", head)).group(1)
    d = os.path.join(stubs_dir, set_name, *pkg.split("."))
    os.makedirs(d, exist_ok=True)
    open(os.path.join(d, cls + ".java"), "w", encoding="utf-8").write(text)
    for dline in ctx.dropped:
        print(f"stubify: {pkg}.{cls}: dropped {dline}", file=sys.stderr)


if __name__ == "__main__":
    main()
