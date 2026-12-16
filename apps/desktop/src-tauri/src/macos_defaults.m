#import <AppKit/AppKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

// Keep OS associations separate from Yworld's per-format preview preferences.
typedef NS_OPTIONS(unsigned, Formats) { Markdown = 1, PDF = 2 };
static NSString *const Asked = @"YworldDefaultAppPromptV1";
static BOOL changing;
BOOL yw_english(void) {
    return [NSUserDefaults.standardUserDefaults boolForKey:@"YworldEnglishUI"];
}

void yw_set_english(bool value) {
    if (yw_english() != value)
        [NSUserDefaults.standardUserDefaults setBool:value forKey:@"YworldEnglishUI"];
}

static NSArray<UTType *> *typesFor(Formats format) {
    if (format == PDF) return @[UTTypePDF];
    NSMutableOrderedSet *types = [NSMutableOrderedSet orderedSet];
    for (NSString *ext in @[@"md", @"markdown"]) {
        UTType *type = [UTType typeWithFilenameExtension:ext];
        // Never claim a generic text type, or a type shared with other extensions.
        if (!type || [type isEqual:UTTypePlainText] || [type isEqual:UTTypeText] ||
            ![@[@"md", @"markdown"] containsObject:type.preferredFilenameExtension.lowercaseString])
            return @[];
        [types addObject:type];
    }
    return types.array;
}

static BOOL isCurrent(UTType *type) {
    NSURL *current = [NSWorkspace.sharedWorkspace URLForApplicationToOpenContentType:type];
    return [current.URLByResolvingSymlinksInPath isEqual:NSBundle.mainBundle.bundleURL.URLByResolvingSymlinksInPath];
}

unsigned yw_default_status(void) {
    unsigned status = 0;
    for (NSNumber *value in @[@(Markdown), @(PDF)]) {
        Formats format = value.unsignedIntValue;
        NSArray *types = typesFor(format);
        if (!types.count) { status |= format << 2; continue; }
        BOOL matches = YES;
        for (UTType *type in types) if (!isCurrent(type)) matches = NO;
        if (matches) status |= format;
    }
    return status;
}

// An isolated QA build must never register itself as a system handler.
static BOOL canSetDefaults(void) {
    NSBundle *bundle = NSBundle.mainBundle;
    return [bundle.bundleIdentifier isEqual:@"app.yworld.desktop"] &&
           [[bundle objectForInfoDictionaryKey:@"CFBundleDocumentTypes"] count] > 0;
}

@interface YWDefaultChoices : NSStackView
@property(nonatomic, weak) NSButton *confirm;
- (void)updateSelection:(id)sender;
@end

@implementation YWDefaultChoices
- (void)updateSelection:(id)sender {
    self.confirm.enabled = NO;
    if (!canSetDefaults()) return;
    for (NSButton *box in self.arrangedSubviews) {
        if (box.state == NSControlStateValueOn) self.confirm.enabled = YES;
    }
}
@end

static void applyNext(NSArray<UTType *> *types, NSUInteger index, void (^done)(void)) {
    if (!canSetDefaults() || index == types.count) { done(); return; }
    UTType *type = types[index];
    if (isCurrent(type)) { applyNext(types, index + 1, done); return; }
    [NSWorkspace.sharedWorkspace setDefaultApplicationAtURL:NSBundle.mainBundle.bundleURL
        toOpenContentType:type completionHandler:^(NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            // A cancellation must not cause another request for the same format.
            if (error && ![type isEqual:UTTypePDF]) {
                NSUInteger next = [types indexOfObject:UTTypePDF];
                if (next == NSNotFound) { done(); return; }
                applyNext(types, next, done);
            } else {
                applyNext(types, index + 1, done);
            }
        });
    }];
}

static void ask(Formats offered, BOOL first, void (^done)(void)) {
    unsigned status = yw_default_status();
    offered &= ~(status | (status >> 2));
    if (!offered && first) [NSUserDefaults.standardUserDefaults setBool:YES forKey:Asked];
    if (!offered || changing) { done(); return; }
    changing = YES;
    BOOL en = yw_english();
    NSAlert *alert = [NSAlert new];
    alert.messageText = en ? @"Use Yworld as your default app?" : @"将 Yworld 设为默认打开应用？";
    alert.informativeText = en
        ? @"Choose which files open in Yworld when you double-click them in Finder. You can change this later in Settings → General."
        : @"在访达中双击所选类型的文件时，将用 Yworld 打开。稍后也可在「设置 → 通用」中设置。";
    if (!canSetDefaults()) {
        alert.informativeText = en ? @"This test build cannot change the default apps on your Mac."
                                   : @"这是独立测试包，不能更改 Mac 的默认应用。";
    }
    YWDefaultChoices *choices = [YWDefaultChoices new];
    choices.orientation = NSUserInterfaceLayoutOrientationVertical;
    choices.alignment = NSLayoutAttributeLeading;
    choices.spacing = 10;
    for (NSNumber *n in @[@(Markdown), @(PDF)]) {
        if (!(offered & n.unsignedIntValue)) continue;
        NSString *title = n.unsignedIntValue == Markdown ? @"Markdown (.md, .markdown)" : @"PDF (.pdf)";
        NSButton *box = [NSButton checkboxWithTitle:title target:choices action:@selector(updateSelection:)];
        box.tag = n.integerValue;
        box.state = first ? NSControlStateValueOff : NSControlStateValueOn;
        [choices addArrangedSubview:box];
    }
    choices.frame = NSMakeRect(0, 0, 290, choices.fittingSize.height);
    alert.accessoryView = choices;
    choices.confirm = [alert addButtonWithTitle:en ? @"Set as Default" : @"设为默认"];
    [alert addButtonWithTitle:first ? (en ? @"Not Now" : @"暂不设置") : (en ? @"Cancel" : @"取消")];
    [choices updateSelection:nil];
    [NSApp activateIgnoringOtherApps:YES];
    NSModalResponse response = [alert runModal];
    if (first) [NSUserDefaults.standardUserDefaults setBool:YES forKey:Asked];
    NSMutableArray *types = [NSMutableArray array];
    unsigned selected = 0;
    if (canSetDefaults() && response == NSAlertFirstButtonReturn) {
        for (NSButton *box in choices.arrangedSubviews) {
            if (box.state != NSControlStateValueOn) continue;
            selected |= box.tag;
            [types addObjectsFromArray:typesFor((Formats)box.tag)];
        }
    }
    applyNext(types, 0, ^{
        changing = NO;
        if (selected && (yw_default_status() & selected) != selected) {
            NSAlert *notice = [NSAlert new];
            notice.messageText = en ? @"Some defaults were not changed" : @"部分默认应用设置未更改";
            notice.informativeText = en ? @"Check Settings → General to try again." : @"可以在「设置 → 通用」查看状态并重试。";
            [notice runModal];
        }
        done();
    });
}

void yw_begin(void (*ready)(void)) {
    if (![NSBundle.mainBundle.bundleURL.pathExtension isEqual:@"app"] ||
        [NSUserDefaults.standardUserDefaults boolForKey:Asked]) {
        ready();
        return;
    }
    // Do not run a modal loop inside Tauri's Ready handler.
    dispatch_async(dispatch_get_main_queue(), ^{ ask(Markdown | PDF, YES, ^{ ready(); }); });
}

void yw_request_default(unsigned format, void *context, void (*complete)(void *, unsigned)) {
    dispatch_async(dispatch_get_main_queue(), ^{
        ask(format, NO, ^{ complete(context, yw_default_status()); });
    });
}
