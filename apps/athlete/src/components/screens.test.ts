import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const athleteSrcRoot = () => {
  const cwd = ts.sys.getCurrentDirectory().replace(/\\/g, '/');
  return cwd.endsWith('/apps/athlete') ? `${cwd}/src` : `${cwd}/apps/athlete/src`;
};

const parseTsx = (relPath: string) => {
  const full = `${athleteSrcRoot()}/${relPath}`;
  const content = ts.sys.readFile(full);
  if (content === undefined) throw new Error(`Missing file: ${full}`);
  return ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
};

/** Collects `{ label, maxLength }` from every `<Input label=... />` or `<Field label=... />`. */
const labeledInputs = (relPath: string) => {
  const sf = parseTsx(relPath);
  const found: { label: string; maxLength: number | null }[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const tag = node.tagName.getText(sf);
      if (tag === 'Input' || tag === 'Field') {
        let label: string | null = null;
        let maxLength: number | null = null;
        for (const prop of node.attributes.properties) {
          if (!ts.isJsxAttribute(prop)) continue;
          const name = prop.name.getText(sf);
          if (name === 'label' && prop.initializer && ts.isStringLiteral(prop.initializer)) {
            label = prop.initializer.text;
          }
          if (
            name === 'maxLength' &&
            prop.initializer &&
            ts.isJsxExpression(prop.initializer) &&
            prop.initializer.expression &&
            ts.isNumericLiteral(prop.initializer.expression)
          ) {
            maxLength = Number(prop.initializer.expression.text);
          }
        }
        if (label) found.push({ label, maxLength });
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return found;
};

describe('person name inputs enforce maxLength={80} (C8)', () => {
  it('caps First name and Last name in profile edit', () => {
    const inputs = labeledInputs('app/(app)/me/edit.tsx');
    expect(inputs).toContainEqual({ label: 'First name', maxLength: 80 });
    expect(inputs).toContainEqual({ label: 'Last name', maxLength: 80 });
  });

  it('caps child First name in child profile edit and add-child rows', () => {
    expect(labeledInputs('app/(app)/child/index.tsx')).toContainEqual({
      label: 'First name',
      maxLength: 80,
    });
    expect(labeledInputs('components/start/ChildRows.tsx')).toContainEqual({
      label: 'First name',
      maxLength: 80,
    });
  });

  it('caps First name and Last name in sign-up and coach invite acceptance', () => {
    const signupInputs = labeledInputs('app/sign-up.tsx');
    expect(signupInputs).toContainEqual({ label: 'First name', maxLength: 80 });
    expect(signupInputs).toContainEqual({ label: 'Last name', maxLength: 80 });

    const inviteInputs = labeledInputs('app/invite/[token].tsx');
    expect(inviteInputs).toContainEqual({ label: 'First name', maxLength: 80 });
    expect(inviteInputs).toContainEqual({ label: 'Last name', maxLength: 80 });
  });
});

describe('communities screen reloads on focus (C7)', () => {
  it('calls useFocusEffect(reload) in app/(app)/me/communities/index.tsx', () => {
    const sf = parseTsx('app/(app)/me/communities/index.tsx');
    let hasFocusReload = false;
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        node.expression.getText(sf) === 'useFocusEffect' &&
        node.arguments.length === 1 &&
        node.arguments[0]?.getText(sf) === 'reload'
      ) {
        hasFocusReload = true;
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    expect(hasFocusReload).toBe(true);
  });
});
