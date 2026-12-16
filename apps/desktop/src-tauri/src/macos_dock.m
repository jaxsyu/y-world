#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

// AppKit owns the menu while tracking. Each item holds its immutable selection
// token, so changes to the recent list cannot redirect an already visible item.
typedef void (*Populate)(void *);
typedef void (*SelectItem)(const char *);
static Populate populate;
static SelectItem selectItem;
static BOOL installed;
extern BOOL yw_english(void);

@interface YWDockTarget : NSObject
@end
@implementation YWDockTarget
- (void)choose:(NSMenuItem *)item {
    NSString *token = item.representedObject;
    dispatch_async(dispatch_get_main_queue(), ^{
        [NSApp activateIgnoringOtherApps:YES];
        selectItem(token.UTF8String);
    });
}
@end
static YWDockTarget *target;

static NSMenuItem *add(NSMenu *menu, NSString *title, NSString *token) {
    NSMenuItem *item = [menu addItemWithTitle:title action:@selector(choose:) keyEquivalent:@""];
    item.target = target;
    item.representedObject = token;
    return item;
}

void yw_dock_entry(void *ptr, const char *path, const char *token) {
    NSMenu *menu = (__bridge NSMenu *)ptr;
    NSString *file = [NSString stringWithUTF8String:path];
    NSMenuItem *item = add(menu, file.lastPathComponent, [NSString stringWithUTF8String:token]);
    item.toolTip = file.stringByAbbreviatingWithTildeInPath;
    NSImage *icon = [NSImage imageWithSystemSymbolName:@"macwindow" accessibilityDescription:nil];
    icon = [icon copy];
    icon.size = NSMakeSize(16, 16);
    item.image = icon;
}

static NSMenu *dockMenu(id self, SEL cmd, NSApplication *app) {
    NSMenu *menu = [NSMenu new];
    populate((__bridge void *)menu);
    if (menu.numberOfItems) [menu addItem:NSMenuItem.separatorItem];
    BOOL en = yw_english();
    add(menu, en ? @"New" : @"新建", @"new");
    add(menu, en ? @"Open…" : @"打开…", @"open");
    return menu;
}

void yw_install_dock(Populate fill, SelectItem action) {
    if (installed) return;
    populate = fill;
    selectItem = action;
    target = [YWDockTarget new];
    // Keep Tauri's application delegate and all its existing selectors intact.
    id<NSApplicationDelegate> delegate = NSApp.delegate;
    installed = class_addMethod(object_getClass(delegate), @selector(applicationDockMenu:),
                                (IMP)dockMenu, "@@:@");
    if (installed) {
        // AppKit caches optional delegate selectors when assigning the delegate.
        NSApp.delegate = nil;
        NSApp.delegate = delegate;
    }
}

void yw_document_window(void *ptr) {
    if (installed) ((__bridge NSWindow *)ptr).excludedFromWindowsMenu = YES;
}

// A sheet needs a live document window. AppKit's windows list also contains
// hidden helper windows, which must never be made visible as sheet parents.
static NSOpenPanel *dockPanel;

bool yw_focus_dock_panel(void) {
    if (!dockPanel) return false;
    [dockPanel makeKeyAndOrderFront:nil];
    return true;
}

void yw_pick_documents(void *parent, const char *extensions, void (*picked)(const char *)) {
    if (yw_focus_dock_panel()) return;
    NSWindow *host = (__bridge NSWindow *)parent;
    if (host.attachedSheet) {
        [host.attachedSheet makeKeyAndOrderFront:nil];
        return;
    }

    NSMutableOrderedSet<UTType *> *types = [NSMutableOrderedSet orderedSet];
    NSString *list = [NSString stringWithUTF8String:extensions];
    for (NSString *ext in [list componentsSeparatedByString:@","]) {
        UTType *type = [UTType typeWithFilenameExtension:ext];
        if (type) [types addObject:type];
    }
    dockPanel = [NSOpenPanel openPanel];
    dockPanel.canChooseDirectories = NO;
    dockPanel.canChooseFiles = YES;
    dockPanel.allowsMultipleSelection = YES;
    dockPanel.allowedContentTypes = types.array;

    void (^finish)(NSModalResponse) = ^(NSModalResponse result) {
        NSArray<NSURL *> *urls = result == NSModalResponseOK ? dockPanel.URLs : @[];
        [dockPanel orderOut:nil];
        dockPanel = nil;
        NSMutableSet *seen = [NSMutableSet set];
        for (NSURL *url in urls) {
            if (!url.isFileURL || !url.fileSystemRepresentation) continue;
            NSURL *key = url.URLByResolvingSymlinksInPath;
            if ([seen containsObject:key]) continue;
            [seen addObject:key];
            picked(url.fileSystemRepresentation);
        }
    };
    if (host.isVisible && !host.isMiniaturized) {
        [dockPanel beginSheetModalForWindow:host completionHandler:finish];
    } else {
        [dockPanel center];
        [dockPanel beginWithCompletionHandler:finish];
    }
}

// macOS owns this per-application list and renders it after the process exits.
static NSUInteger recentLimit;
static NSString *const importedKey = @"YworldImportedRecentDocumentsV1";

void yw_finish_import(void) {
    [NSUserDefaults.standardUserDefaults setBool:YES forKey:importedKey];
}

bool yw_start_recents(size_t limit) {
    if (![NSBundle.mainBundle.bundleURL.pathExtension isEqual:@"app"]) return false;
    NSDocumentController *controller = NSDocumentController.sharedDocumentController;
    recentLimit = MIN(limit, controller.maximumRecentDocumentCount);
    if ([NSUserDefaults.standardUserDefaults boolForKey:importedKey]) return false;
    if (recentLimit && !controller.recentDocumentURLs.count) return true;
    yw_finish_import();
    return false;
}

void yw_recent_document(const char *path, bool forget) {
    if (!recentLimit) return;
    NSString *file = [NSString stringWithUTF8String:path];
    if (!file.isAbsolutePath) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        NSDocumentController *controller = NSDocumentController.sharedDocumentController;
        NSURL *url = [NSURL fileURLWithPath:file isDirectory:NO];
        if (!forget) {
            [controller noteNewRecentDocumentURL:url];
            if (controller.maximumRecentDocumentCount <= recentLimit) return;
        }
        // AppKit provides no single-item removal. Rebuild only this app's own
        // surviving entries, oldest first, without reimporting cleared history.
        NSMutableArray<NSURL *> *remaining = controller.recentDocumentURLs.mutableCopy;
        NSUInteger count = remaining.count;
        if (forget) [remaining removeObject:url];
        if (remaining.count == count && count <= recentLimit) return;
        if (remaining.count > recentLimit)
            [remaining removeObjectsInRange:NSMakeRange(recentLimit, remaining.count - recentLimit)];
        [controller clearRecentDocuments:nil];
        for (NSURL *item in remaining.reverseObjectEnumerator)
            [controller noteNewRecentDocumentURL:item];
    });
}
