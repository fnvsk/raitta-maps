use unicode_normalization::UnicodeNormalization;

fn cyrillic(c: char) -> Option<&'static str> {
    Some(match c {
        'а' => "a",
        'б' => "b",
        'в' => "v",
        'г' => "g",
        'д' => "d",
        'е' | 'ё' | 'э' => "e",
        'ж' => "zh",
        'з' => "z",
        'и' => "i",
        'й' => "j",
        'к' => "k",
        'л' => "l",
        'м' => "m",
        'н' => "n",
        'о' => "o",
        'п' => "p",
        'р' => "r",
        'с' => "s",
        'т' => "t",
        'у' => "u",
        'ф' => "f",
        'х' => "h",
        'ц' => "ts",
        'ч' => "ch",
        'ш' | 'щ' => "sh",
        'ъ' | 'ь' => "",
        'ы' => "y",
        'ю' => "ju",
        'я' => "ja",
        _ => return None,
    })
}

pub fn fold(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.to_lowercase().nfd() {
        if unicode_normalization::char::is_combining_mark(c) {
            continue;
        }
        if let Some(latin) = cyrillic(c) {
            out.push_str(latin);
        } else if c.is_alphanumeric() {
            out.push(c);
        } else {
            out.push(' ');
        }
    }
    out
}

pub fn tokens(text: &str) -> Vec<String> {
    fold(text).split_whitespace().map(str::to_string).collect()
}

pub fn within_one(query: &str, token: &str) -> bool {
    let q: Vec<char> = query.chars().collect();
    let t: Vec<char> = token.chars().collect();
    let candidates = [q.len().saturating_sub(1), q.len(), q.len() + 1];
    candidates.iter().any(|&n| n <= t.len() && edits(&q, &t[..n]) <= 1)
}

fn edits(a: &[char], b: &[char]) -> usize {
    if a.len().abs_diff(b.len()) > 1 {
        return 2;
    }
    let mut previous: Vec<usize> = (0..=b.len()).collect();
    let mut before_previous = previous.clone();
    for i in 1..=a.len() {
        let mut current = vec![i; b.len() + 1];
        for j in 1..=b.len() {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            current[j] = (previous[j] + 1).min(current[j - 1] + 1).min(previous[j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                current[j] = current[j].min(before_previous[j - 2] + 1);
            }
        }
        before_previous = previous;
        previous = current;
    }
    previous[b.len()]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folds_finnish_and_cyrillic() {
        assert_eq!(fold("Hervannan Valtaväylä"), "hervannan valtavayla");
        assert_eq!(fold("Лидл"), "lidl");
        assert_eq!(fold("Тампере"), "tampere");
    }

    #[test]
    fn allows_one_typo() {
        assert!(within_one("tampree", "tampere"));
        assert!(within_one("hervnta", "hervanta"));
        assert!(!within_one("turku", "tampere"));
    }
}
