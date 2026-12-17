//go:build darwin && cgo

#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#include <stdlib.h>

extern void goOnFilesDropped(char* joinedPaths);
extern void goOnDragStateChanged(int active);

static NSString* extractJoinedFilePaths(NSPasteboard* pb) {
    NSArray<NSURL*>* urls = [pb readObjectsForClasses:@[[NSURL class]]
                                              options:@{NSPasteboardURLReadingFileURLsOnlyKey: @YES}];
    if (!urls || urls.count == 0) {
        return nil;
    }
    NSMutableArray<NSString*>* paths = [NSMutableArray arrayWithCapacity:urls.count];
    for (NSURL* url in urls) {
        if (url.path.length > 0) {
            [paths addObject:url.path];
        }
    }
    if (paths.count == 0) {
        return nil;
    }
    return [paths componentsJoinedByString:@"\n"];
}

@interface CfDropWebView : WKWebView
@end

@implementation CfDropWebView

- (NSDragOperation)draggingEntered:(id<NSDraggingInfo>)sender {
    NSString* joined = extractJoinedFilePaths([sender draggingPasteboard]);
    if (joined != nil) {
        goOnDragStateChanged(1);
        return NSDragOperationCopy;
    }
    return [super draggingEntered:sender];
}

- (NSDragOperation)draggingUpdated:(id<NSDraggingInfo>)sender {
    NSString* joined = extractJoinedFilePaths([sender draggingPasteboard]);
    if (joined != nil) {
        return NSDragOperationCopy;
    }
    return [super draggingUpdated:sender];
}

- (void)draggingExited:(id<NSDraggingInfo>)sender {
    goOnDragStateChanged(0);
    [super draggingExited:sender];
}

- (void)draggingEnded:(id<NSDraggingInfo>)sender {
    goOnDragStateChanged(0);
    [super draggingEnded:sender];
}

- (BOOL)performDragOperation:(id<NSDraggingInfo>)sender {
    goOnDragStateChanged(0);
    NSString* joined = extractJoinedFilePaths([sender draggingPasteboard]);
    if (joined != nil) {
        goOnFilesDropped((char*)[joined UTF8String]);
        return YES;
    }
    return [super performDragOperation:sender];
}

- (void)willOpenMenu:(NSMenu*)menu withEvent:(NSEvent*)event {
    [super willOpenMenu:menu withEvent:event];
    NSSet* blocked = [NSSet setWithArray:@[
        @"WKMenuItemIdentifierReload",
        @"WKMenuItemIdentifierGoBack",
        @"WKMenuItemIdentifierGoForward",
        @"WKMenuItemIdentifierOpenLinkInNewWindow",
        @"WKMenuItemIdentifierDownloadLinkedFile"
    ]];
    for (NSInteger i = menu.numberOfItems - 1; i >= 0; i--) {
        NSMenuItem* item = [menu itemAtIndex:i];
        if (item.identifier && [blocked containsObject:item.identifier]) {
            [menu removeItemAtIndex:i];
        }
    }
}

@end

@interface CfDropDelegate : NSObject <NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate>
@property (nonatomic, strong) NSWindow* window;
@property (nonatomic, strong) CfDropWebView* webView;
@property (nonatomic, copy) NSString* initialURL;
@property (nonatomic, copy) NSString* windowTitle;
@property (nonatomic, assign) int width;
@property (nonatomic, assign) int height;
@property (nonatomic, assign) int minWidth;
@property (nonatomic, assign) int minHeight;
@end

static CfDropDelegate* gDelegate = nil;

@implementation CfDropDelegate

- (void)setupMenuBar {
    NSMenu* mainMenu = [[NSMenu alloc] init];

    NSMenuItem* appMenuItem = [[NSMenuItem alloc] init];
    [mainMenu addItem:appMenuItem];
    NSMenu* appMenu = [[NSMenu alloc] init];
    [appMenu addItemWithTitle:@"Hide CF Drop" action:@selector(hide:) keyEquivalent:@"h"];
    [appMenu addItem:[NSMenuItem separatorItem]];
    [appMenu addItemWithTitle:@"Quit CF Drop" action:@selector(terminate:) keyEquivalent:@"q"];
    [appMenuItem setSubmenu:appMenu];

    NSMenuItem* editMenuItem = [[NSMenuItem alloc] init];
    [mainMenu addItem:editMenuItem];
    NSMenu* editMenu = [[NSMenu alloc] initWithTitle:@"Edit"];
    [editMenu addItemWithTitle:@"Undo" action:@selector(undo:) keyEquivalent:@"z"];
    [editMenu addItemWithTitle:@"Redo" action:@selector(redo:) keyEquivalent:@"Z"];
    [editMenu addItem:[NSMenuItem separatorItem]];
    [editMenu addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@"x"];
    [editMenu addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"];
    [editMenu addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"];
    [editMenu addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@"a"];
    [editMenuItem setSubmenu:editMenu];

    NSMenuItem* windowMenuItem = [[NSMenuItem alloc] init];
    [mainMenu addItem:windowMenuItem];
    NSMenu* windowMenu = [[NSMenu alloc] initWithTitle:@"Window"];
    [windowMenu addItemWithTitle:@"Close" action:@selector(performClose:) keyEquivalent:@"w"];
    [windowMenu addItemWithTitle:@"Minimize" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    [windowMenuItem setSubmenu:windowMenu];

    [NSApp setMainMenu:mainMenu];
}

- (void)createWindowAndWebView {
    NSRect frame = NSMakeRect(0, 0, self.width, self.height);
    NSWindowStyleMask style = NSWindowStyleMaskTitled |
                              NSWindowStyleMaskClosable |
                              NSWindowStyleMaskMiniaturizable |
                              NSWindowStyleMaskResizable |
                              NSWindowStyleMaskFullSizeContentView;

    self.window = [[NSWindow alloc] initWithContentRect:frame
                                              styleMask:style
                                                backing:NSBackingStoreBuffered
                                                  defer:NO];
    self.window.title = self.windowTitle ?: @"CF Drop";
    self.window.titleVisibility = NSWindowTitleHidden;
    self.window.titlebarAppearsTransparent = YES;
    self.window.minSize = NSMakeSize(self.minWidth, self.minHeight);
    [self.window center];
    [self.window setFrameAutosaveName:@"CfDropNativeMainWindow"];

    BOOL isDark = YES;
    if (@available(macOS 10.14, *)) {
        NSAppearanceName match = [NSApp.effectiveAppearance bestMatchFromAppearancesWithNames:@[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]];
        isDark = [match isEqualToString:NSAppearanceNameDarkAqua];
    }
    if (isDark) {
        self.window.backgroundColor = [NSColor colorWithRed:9.0/255.0 green:13.0/255.0 blue:20.0/255.0 alpha:1.0];
    } else {
        self.window.backgroundColor = [NSColor colorWithRed:244.0/255.0 green:246.0/255.0 blue:250.0/255.0 alpha:1.0];
    }

    WKWebViewConfiguration* config = [[WKWebViewConfiguration alloc] init];
    self.webView = [[CfDropWebView alloc] initWithFrame:self.window.contentView.bounds configuration:config];
    self.webView.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    self.webView.navigationDelegate = self;
    self.webView.UIDelegate = self;
    self.webView.allowsBackForwardNavigationGestures = NO;
    self.webView.allowsMagnification = NO;
    [self.webView setValue:@NO forKey:@"drawsBackground"];
    [self.webView registerForDraggedTypes:@[NSPasteboardTypeFileURL]];

    [self.window.contentView addSubview:self.webView];

    NSURL* url = [NSURL URLWithString:self.initialURL];
    [self.webView loadRequest:[NSURLRequest requestWithURL:url]];

    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
}

- (void)applicationDidFinishLaunching:(NSNotification*)notification {
    [self setupMenuBar];
    [self createWindowAndWebView];
}

- (BOOL)applicationShouldHandleReopen:(NSApplication*)sender hasVisibleWindows:(BOOL)flag {
    if (!flag && self.window != nil) {
        [self.window makeKeyAndOrderFront:nil];
    }
    [NSApp activateIgnoringOtherApps:YES];
    return YES;
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication*)sender {
    return NO;
}

- (void)application:(NSApplication*)sender openFiles:(NSArray<NSString*>*)filenames {
    if (filenames.count > 0) {
        NSString* joined = [filenames componentsJoinedByString:@"\n"];
        goOnFilesDropped((char*)[joined UTF8String]);
        [sender replyToOpenOrPrint:NSApplicationDelegateReplySuccess];
    }
}

- (void)webView:(WKWebView*)webView
decidePolicyForNavigationAction:(WKNavigationAction*)navigationAction
decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    NSURL* url = navigationAction.request.URL;
    if (url && ([url.scheme isEqualToString:@"http"] || [url.scheme isEqualToString:@"https"])) {
        if (![url.host isEqualToString:@"127.0.0.1"]) {
            [[NSWorkspace sharedWorkspace] openURL:url];
            decisionHandler(WKNavigationActionPolicyCancel);
            return;
        }
    }
    decisionHandler(WKNavigationActionPolicyAllow);
}

- (void)webView:(WKWebView*)webView
runOpenPanelWithParameters:(WKOpenPanelParameters*)parameters
initiatedByFrame:(WKFrameInfo*)frame
completionHandler:(void (^)(NSArray<NSURL*>* _Nullable URLs))completionHandler {
    NSOpenPanel* panel = [NSOpenPanel openPanel];
    panel.canChooseFiles = YES;
    panel.canChooseDirectories = NO;
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection;
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result) {
        if (result == NSModalResponseOK) {
            completionHandler(panel.URLs);
        } else {
            completionHandler(nil);
        }
    }];
}

@end

void cfdrop_run(const char* title, const char* url, int w, int h, int minW, int minH) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
        gDelegate = [[CfDropDelegate alloc] init];
        gDelegate.windowTitle = [NSString stringWithUTF8String:title];
        gDelegate.initialURL = [NSString stringWithUTF8String:url];
        gDelegate.width = w;
        gDelegate.height = h;
        gDelegate.minWidth = minW;
        gDelegate.minHeight = minH;
        [NSApp setDelegate:gDelegate];
        [NSApp run];
    }
}

void cfdrop_focus(void) {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (gDelegate && gDelegate.window) {
            if ([gDelegate.window isMiniaturized]) {
                [gDelegate.window deminiaturize:nil];
            }
            [gDelegate.window makeKeyAndOrderFront:nil];
            [NSApp activateIgnoringOtherApps:YES];
        }
    });
}

void cfdrop_eval_js(const char* script) {
    NSString* js = [NSString stringWithUTF8String:script];
    dispatch_async(dispatch_get_main_queue(), ^{
        if (gDelegate && gDelegate.webView) {
            [gDelegate.webView evaluateJavaScript:js completionHandler:nil];
        }
    });
}

char* cfdrop_pick_files(void) {
    __block char* result = NULL;
    void (^block)(void) = ^{
        NSOpenPanel* panel = [NSOpenPanel openPanel];
        panel.canChooseFiles = YES;
        panel.canChooseDirectories = NO;
        panel.allowsMultipleSelection = YES;
        if ([panel runModal] == NSModalResponseOK && panel.URLs.count > 0) {
            NSMutableArray<NSString*>* paths = [NSMutableArray arrayWithCapacity:panel.URLs.count];
            for (NSURL* u in panel.URLs) {
                if (u.path.length > 0) {
                    [paths addObject:u.path];
                }
            }
            if (paths.count > 0) {
                NSString* joined = [paths componentsJoinedByString:@"\n"];
                result = strdup([joined UTF8String]);
            }
        }
    };
    if ([NSThread isMainThread]) {
        block();
    } else {
        dispatch_sync(dispatch_get_main_queue(), block);
    }
    return result;
}

void cfdrop_copy_text(const char* text) {
    NSString* str = [NSString stringWithUTF8String:text];
    dispatch_async(dispatch_get_main_queue(), ^{
        NSPasteboard* pb = [NSPasteboard generalPasteboard];
        [pb clearContents];
        [pb setString:str forType:NSPasteboardTypeString];
    });
}

int cfdrop_open_external(const char* urlStr) {
    NSString* raw = [NSString stringWithUTF8String:urlStr];
    NSURL* url = [NSURL URLWithString:raw];
    if (!url) return 0;
    __block BOOL ok = NO;
    void (^block)(void) = ^{
        ok = [[NSWorkspace sharedWorkspace] openURL:url];
    };
    if ([NSThread isMainThread]) {
        block();
    } else {
        dispatch_sync(dispatch_get_main_queue(), block);
    }
    return ok ? 1 : 0;
}

void cfdrop_quit(void) {
    dispatch_async(dispatch_get_main_queue(), ^{
        [NSApp terminate:nil];
    });
}
